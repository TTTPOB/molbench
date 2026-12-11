"""Shared protection for third-party process-global state used by request workers."""

from threading import Lock

# Bio.Restriction stores the current DNA and results on shared enzyme classes.
restriction_lock = Lock()
# Python 3.12 warning filters and capture hooks are process-global.
warning_capture_lock = Lock()
