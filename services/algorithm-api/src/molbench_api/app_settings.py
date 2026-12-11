"""Resolve runtime settings once when the algorithm service starts."""

from .configuration import load_config

settings = load_config()
