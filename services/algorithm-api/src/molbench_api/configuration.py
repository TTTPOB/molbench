"""Load the shared runtime contract at the algorithm service entry boundary."""

from copy import deepcopy
import json
import os
from pathlib import Path
import re
import tomllib
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import BeforeValidator, ConfigDict, Field, StringConstraints, ValidationError, create_model
from pydantic_settings import BaseSettings, PydanticBaseSettingsSource, SettingsConfigDict

SCHEMA = json.loads((Path(__file__).parents[4] / 'packages/config/schema.json').read_text())


def fail(source, name, reason):
    raise ValueError(f'{source}: {name}: {reason}') from None


def table_model(name, node):
    fields = {}
    for key, rule in node['properties'].items():
        kind = rule['type']
        annotation = {
            'string': str,
            'integer': Annotated[
                int,
                BeforeValidator(
                    lambda value: int(value) if isinstance(value, float) and value.is_integer() else value
                ),
            ],
            'boolean': bool,
        }.get(kind)
        if kind == 'array':
            annotation = list[Annotated[str, StringConstraints(min_length=rule['items'].get('minLength'))]]
        default = deepcopy(rule.get('default'))
        if 'default' not in rule:
            annotation = annotation | None
        constraints = {
            out: rule[inp]
            for inp, out in [('minLength', 'min_length'), ('minimum', 'ge'), ('maximum', 'le')]
            if inp in rule
        }
        fields[key] = (annotation, Field(default=default, **constraints))
    return create_model(name, __config__=ConfigDict(extra='forbid', strict=True, hide_input_in_errors=True), **fields)


TABLES = {name: table_model(name, node) for name, node in SCHEMA['properties'].items()}
INPUT = create_model(
    'ConfigurationFile',
    __config__=ConfigDict(extra='forbid', strict=True, hide_input_in_errors=True),
    **{name: (model, Field(default_factory=model)) for name, model in TABLES.items()},
)


def validate_file(data, source):
    try:
        INPUT.model_validate(data)
    except ValidationError as error:
        detail = error.errors(include_input=False)[0]
        fail(source, '.'.join(map(str, detail['loc'])), detail['msg'])


def parse_url(value, source, name):
    try:
        parsed = urlsplit(value)
        if not parsed.hostname:
            raise ValueError()
        _ = parsed.port
        return parsed
    except ValueError:
        fail(source, name, 'invalid URL')


def origin(url):
    port = f':{url.port}' if url.port and url.port != 80 else ''
    return f'{url.scheme}://{url.hostname}{port}'


def read_configuration(cwd, env):
    known_overrides = {
        f'MOLBENCH_{table.upper()}__{key.upper()}'
        for table, node in SCHEMA['properties'].items()
        for key in node['properties']
    }
    for variable in env:
        if (
            variable.upper().startswith('MOLBENCH_')
            and ('__' in variable or variable.upper() == 'MOLBENCH_CONFIG')
            and variable != 'MOLBENCH_CONFIG'
            and variable not in known_overrides
        ):
            fail('environment', variable, 'unknown configuration override; use the documented uppercase variable name')
    explicit = 'MOLBENCH_CONFIG' in env
    file = Path(os.path.abspath(os.path.join(cwd, env.get('MOLBENCH_CONFIG', 'molbench.toml'))))
    source = str(file) if explicit or file.exists() else 'built-in defaults'
    data = {}
    if source != 'built-in defaults':
        try:
            text = file.read_text()
        except OSError:
            fail(source, 'config', 'cannot read configuration file')
        try:
            data = tomllib.loads(text)
        except tomllib.TOMLDecodeError:
            fail(source, 'config', 'invalid TOML')
    validate_file(data, source)
    result = {name: {} for name in TABLES}
    for table, node in SCHEMA['properties'].items():
        for key, rule in node['properties'].items():
            name = f'{table}.{key}'
            variable = f'MOLBENCH_{table.upper()}__{key.upper()}'
            from_file = key in data.get(table, {})
            if from_file and rule.get('x-env-only'):
                fail(source, name, 'environment only')
            if from_file and rule.get('x-sensitive-userinfo'):
                url = parse_url(data[table][key], source, name)
                if url.username or url.password:
                    fail(source, name, 'authenticated proxy must use environment')
            value = deepcopy(data[table][key] if from_file else rule.get('default'))
            from_env = variable in env
            provenance = variable if from_env else source
            if from_env:
                value = env[variable]
                if rule['type'] == 'boolean':
                    if value not in ('true', 'false'):
                        fail(provenance, name, 'expected true or false')
                    value = value == 'true'
                elif rule['type'] == 'integer':
                    if not re.fullmatch(r'-?[0-9]+', value):
                        fail(provenance, name, 'expected decimal integer')
                    value = int(value)
                elif rule['type'] == 'array':
                    try:
                        value = json.loads(value)
                    except ValueError:
                        fail(provenance, name, 'expected JSON array')
            if value is None:
                if from_env:
                    fail(provenance, name, 'expected JSON array')
                continue
            if rule.get('minLength') and isinstance(value, str) and len(value) < rule['minLength']:
                fail(provenance, name, 'string is empty')
            if rule.get('x-path'):
                value = os.path.abspath(os.path.join(cwd if from_env else file.parent, value))
            if rule.get('x-service-url'):
                url = parse_url(value, provenance, name)
                if (
                    url.scheme != 'http'
                    or url.hostname not in ('127.0.0.1', 'localhost')
                    or url.username
                    or url.password
                    or url.path not in ('', '/')
                    or url.query
                    or url.fragment
                    or url.port == 0
                ):
                    fail(provenance, name, 'expected loopback HTTP origin with nonzero port')
                value = origin(url)
            elif rule.get('x-url'):
                if parse_url(value, provenance, name).scheme not in ('http', 'https', 'socks5', 'socks5h'):
                    fail(provenance, name, 'unsupported proxy URL scheme')
            if rule.get('x-readable') and not os.access(value, os.R_OK):
                fail(provenance, name, 'file is not readable')
            result[table][key] = value
    if 'state_dir' not in result['bridge']:
        result['bridge']['state_dir'] = os.path.abspath(
            os.path.join(env.get('XDG_STATE_HOME') or str(Path.home() / '.local/state'), 'molbench')
        )
    if 'allowed_origins' not in result['algorithm_api']:
        url = urlsplit(result['workbench']['url'])
        port = f':{url.port}' if url.port else ''
        result['algorithm_api']['allowed_origins'] = list(
            dict.fromkeys([origin(url), f'http://127.0.0.1{port}', f'http://localhost{port}'])
        )
    validate_file(result, source)
    return result


class RuntimeSource(PydanticBaseSettingsSource):
    def get_field_value(self, field, field_name):
        return None, field_name, False

    def __call__(self):
        return read_configuration(os.getcwd(), os.environ)


class RuntimeSettings(BaseSettings):
    model_config = SettingsConfigDict(extra='forbid', strict=True, hide_input_in_errors=True)

    @classmethod
    def settings_customise_sources(
        cls, settings_cls, init_settings, env_settings, dotenv_settings, file_secret_settings
    ):
        # One source owns precedence and parsing; dotenv and secret directories are not implicit inputs.
        return (RuntimeSource(settings_cls),)


Settings = create_model(
    'Settings',
    __base__=RuntimeSettings,
    **{name: (model, Field(default_factory=model)) for name, model in TABLES.items()},
)


def load_config():
    return Settings()
