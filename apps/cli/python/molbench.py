"""MolBench client for scripts started by `molbench py`.

    with molbench.connect() as mb:
        receipt = mb.inspectSequence(sequenceIds=[1])

Commands return a receipt (.result, .revision, .workspaceRevision, .stateSeq)
or raise MolbenchError (.code, .params, .details, .status).
Run `molbench py --help` for the overview and mb.help(name) for one command.
"""

from __future__ import annotations

import json
import os
import sys
import threading
from types import SimpleNamespace


class MolbenchError(RuntimeError):
    def __init__(self, code, params=None, details=None, status=None):
        super().__init__(code)
        self.code = code
        self.params = {} if params is None else params
        self.details = details
        self.status = status


class Receipt(SimpleNamespace):
    """Successful command result; .result is plain JSON data (dict, list or scalar)."""


class _Client:
    def __init__(self, session=None):
        if sys.version_info < (3, 10):
            raise MolbenchError("CLI_PY_VERSION_REQUIRED", {"minimum": "3.10"})
        self._request = os.fdopen(3, "w", encoding="utf-8", buffering=1)
        try:
            self._response = os.fdopen(4, "r", encoding="utf-8")
        except BaseException:
            self._request.close()
            raise
        self._lock = threading.Lock()
        self._doc = None
        self._session = session

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        try:
            self._request.close()
        except BrokenPipeError:
            pass
        finally:
            self._response.close()

    def __getattr__(self, operation):
        if operation.startswith("_"):
            raise AttributeError(operation)
        return lambda **params: self.command(operation, **params)

    def _call(self, operation, params, doc, help_request=False):
        if not self._lock.acquire(blocking=False):
            raise MolbenchError("CLI_PY_REQUEST_IN_FLIGHT")
        try:
            request = {"operation": operation, "params": params}
            if self._session is not None:
                request["session"] = self._session
            if doc is not None:
                request["doc"] = doc
            if help_request:
                request["help"] = True
            encoded = json.dumps(request, allow_nan=False) + "\n"
            try:
                self._request.write(encoded)
                self._request.flush()
                line = self._response.readline()
            except (OSError, ValueError) as cause:
                raise MolbenchError("CLI_PY_EOF") from cause
            if not line:
                raise MolbenchError("CLI_PY_EOF")
            receipt = json.loads(line)
            if not receipt["ok"]:
                raise MolbenchError(receipt["code"], receipt["params"], receipt["details"], receipt["status"])
            return Receipt(**receipt)
        finally:
            self._lock.release()

    def command(self, operation, *, doc=None, **params):
        if doc is None and operation != "inspectWorkspace":
            doc = self._doc
        return self._call(operation, params, doc)

    def help(self, operation, *, doc=None):
        return self._call(operation, {}, doc, help_request=True).result

    def use(self, key):
        if not isinstance(key, str) or not key:
            raise MolbenchError("CLI_INVALID_VALUE", {"field": "doc", "expected": "string"})
        self._doc = key
        return self


def connect(*, session=None):
    return _Client(session=session)
