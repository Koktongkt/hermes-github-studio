"""Agent-side registration for GitHub Studio.

The feature is UI-first; its REST API lives in dashboard/plugin_api.py.
"""


def register(ctx):
    """Register no agent tools; the enabled plugin gates the REST backend."""
    return None
