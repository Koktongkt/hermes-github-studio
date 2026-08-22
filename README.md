# GitHub Studio

A native Hermes Desktop plugin for browsing the GitHub account authenticated by the local `gh` CLI.

## Features

- Authenticated profile and compact repository statistics
- Correct GitHub **Starred** count via GraphQL, kept distinct from stars received by owned repositories
- Public and private repositories, searchable and filterable
- Recent public GitHub activity
- Year-selectable contribution calendar with per-day hover details
- Repository detail view with languages, recent commits, and open pull requests
- Native themed repository filters and contribution-year menus
- Draggable repository/details split view
- Collapsible default-branch file listing and GitHub-rendered README
- Installable independently in every Hermes profile
- Native sidebar route, command-palette entry, and status-bar count
- 60-second cached refresh with per-source failure isolation

## Install

```bash
hermes plugins install Koktongkt/hermes-github-studio --enable
```

Then enable **GitHub Studio** under Hermes Desktop → Settings → Plugins. Repeat the install command with the target profile's `HERMES_HOME` when using isolated named profiles.

## Authentication

GitHub Studio never stores or exposes a token. Its Python backend asks the installed GitHub CLI for the active account token with `gh auth token`, then calls GitHub's REST API server-side. No API key, token, `.env` file, or credential is included in this repository.

## Enable

The unified plugin has two security gates:

1. Agent/backend: `hermes plugins enable github-studio`
2. Desktop UI: Settings → Plugins → **GitHub Studio**

Restart the gateway after enabling the backend. The desktop half hot-reloads automatically; use the command palette action **Reload desktop plugins** if needed.

## Files

- `plugin.yaml` / `plugin.py` — Hermes plugin package
- `dashboard/plugin_api.py` — authenticated GitHub REST adapter
- `desktop/plugin.js` — native Hermes Desktop page
