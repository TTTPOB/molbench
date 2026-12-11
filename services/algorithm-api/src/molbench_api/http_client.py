# Response and network errors are imported by algorithm callers from this boundary.
from httpx import (  # noqa: F401
    Response,
    AsyncClient,
    ConnectError,
    TimeoutException,
    Request,
)
from fastapi import HTTPException
import os
import ssl
import certifi
from .app_settings import settings


async def enforce_external_policy(request: Request):
    # A request hook precedes routing, including explicit and environment proxy mounts and redirects.
    if not settings.external.enabled:
        raise HTTPException(403, {'code': 'EXTERNAL_REQUESTS_DISABLED'})
    if not any(str(request.url).startswith(url) for url in settings.external.allowed_url_prefixes):
        raise HTTPException(403, 'External URL is not allowed')


def get_http_client():
    # httpx 0.28 rejects bracketed IPv6 NO_PROXY entries such as [::1].
    # Normalize only this process environment, preserving every other entry and proxy setting.
    for name in ('no_proxy', 'NO_PROXY'):
        if name in os.environ:
            entries = []
            for entry in os.environ[name].split(','):
                entry = entry.strip()
                if entry.startswith('[') and entry.endswith(']') and ':' in entry:
                    entry = entry[1:-1]
                if entry not in entries:
                    entries.append(entry)
            os.environ[name] = ','.join(entries)
    context = True
    if settings.external.proxy_cert_file:
        context = ssl.create_default_context(
            cafile=os.environ.get('SSL_CERT_FILE', certifi.where()), capath=os.environ.get('SSL_CERT_DIR')
        )
        context.load_verify_locations(cafile=settings.external.proxy_cert_file)
    return AsyncClient(
        proxy=settings.external.proxy_url,
        verify=context,
        trust_env=True,
        event_hooks={'request': [enforce_external_policy]},
    )
