import {
  host,
  useQuery,
  queryClient,
  useValue,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  PALETTE_AREA,
  STATUSBAR_AREAS,
  Codicon,
  Skeleton,
  ErrorState,
  EmptyState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  haptic
} from '@hermes/plugin-sdk'
import { useEffect, useMemo, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const PLUGIN_ID = 'github-studio'
const ROUTE = '/github-studio'
let pluginContext = null

const cx = (...values) => values.filter(Boolean).join(' ')
const openExternal = (url) => {
  if (!url || !pluginContext) return
  let target
  try {
    target = new URL(url)
  } catch {
    return
  }
  if (target.protocol !== 'https:') return
  haptic('tap')
  void pluginContext.os.openExternal(target.toString())
}
const timeAgo = (value) => {
  if (!value) return 'unknown'
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000))
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  if (seconds < 2592000) return `${Math.floor(seconds / 86400)}d ago`
  if (seconds < 31536000) return `${Math.floor(seconds / 2592000)}mo ago`
  return `${Math.floor(seconds / 31536000)}y ago`
}
const formatNumber = (value) => new Intl.NumberFormat().format(value || 0)
const overviewKey = [PLUGIN_ID, 'overview']

const refreshAll = async () => {
  await pluginContext.rest('/refresh', { method: 'POST', timeoutMs: 30000 })
  await queryClient.invalidateQueries({ queryKey: [PLUGIN_ID], exact: false })
}


function useOverview() {
  return useQuery({
    queryKey: overviewKey,
    queryFn: () => pluginContext.rest('/overview', { timeoutMs: 30000 }),
    refetchInterval: 60000,
    staleTime: 45000,
    retry: 1
  })
}

function useRepoDetail(fullName) {
  const [owner, name] = (fullName || '').split('/')
  return useQuery({
    queryKey: [PLUGIN_ID, 'repo', fullName],
    queryFn: () => pluginContext.rest(`/repo/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { timeoutMs: 30000 }),
    enabled: Boolean(owner && name),
    staleTime: 90000,
    retry: 1
  })
}

function useContributions(year) {
  return useQuery({
    queryKey: [PLUGIN_ID, 'contributions', year],
    queryFn: () => pluginContext.rest(`/contributions?year=${year}`, { timeoutMs: 30000 }),
    staleTime: 540000,
    retry: 1
  })
}

function IconText({ icon, children, className }) {
  return jsxs('span', {
    className: cx('inline-flex items-center gap-1.5', className),
    children: [jsx(Codicon, { name: icon }), children]
  })
}

function Pill({ children, accent = false }) {
  return jsx('span', {
    className: cx(
      'inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem]',
      accent
        ? 'border-(--ui-accent) text-(--ui-accent)'
        : 'border-(--ui-stroke-secondary) text-(--ui-text-tertiary)'
    ),
    children
  })
}

function ThemeSelect({ value, onValueChange, options, className }) {
  return jsx(Select, {
    value: String(value),
    onValueChange,
    children: [
      jsx(SelectTrigger, {
        className: cx('h-8 border-(--ui-stroke-secondary) bg-(--ui-bg-secondary) text-xs text-(--ui-text-primary)', className),
        children: jsx(SelectValue, {})
      }),
      jsx(SelectContent, {
        children: options.map((option) => jsx(SelectItem, { value: String(option.value), children: option.label }, option.value))
      })
    ]
  })
}

function Metric({ label, value, icon }) {
  return jsxs('div', {
    className: 'min-w-0 rounded-md border border-(--ui-stroke-secondary) p-3',
    children: [
      jsx(IconText, { icon, className: 'text-xs text-(--ui-text-tertiary)', children: label }),
      jsx('div', { className: 'mt-1 text-xl font-semibold tabular-nums', children: formatNumber(value) })
    ]
  })
}

function MiniStat({ label, value, icon }) {
  return jsxs('div', {
    className: 'inline-flex items-center gap-1.5 whitespace-nowrap border-r border-(--ui-stroke-secondary) px-3 text-xs last:border-r-0',
    children: [
      jsx(Codicon, { name: icon }),
      jsx('span', { className: 'font-semibold tabular-nums', children: formatNumber(value) }),
      jsx('span', { className: 'text-(--ui-text-tertiary)', children: label })
    ]
  })
}

function ProfileHeader({ profile, stats, isFetching, onRefresh }) {
  return jsxs('div', {
    className: 'flex flex-wrap items-center justify-between gap-3 border-b border-(--ui-stroke-secondary) px-4 py-2',
    children: [
      jsxs('div', {
        className: 'flex min-w-0 items-center gap-3',
        children: [
          jsx('img', {
            src: profile.avatar_url,
            alt: '',
            className: 'h-8 w-8 shrink-0 rounded-full border border-(--ui-stroke-secondary)'
          }),
          jsxs('div', {
            className: 'min-w-0',
            children: [
              jsxs('button', {
                type: 'button',
                className: 'flex max-w-full items-center gap-2 text-left font-semibold hover:text-(--ui-accent)',
                onClick: () => openExternal(profile.html_url),
                children: [
                  jsx('span', { className: 'truncate', children: profile.name }),
                  jsx('span', { className: 'truncate text-sm font-normal text-(--ui-text-tertiary)', children: `@${profile.login}` })
                ]
              }),
              profile.bio ? jsx('div', {
                className: 'line-clamp-1 text-[0.6875rem] text-(--ui-text-secondary)',
                children: profile.bio
              }) : null
            ]
          })
        ]
      }),
      jsxs('div', {
        className: 'flex items-center gap-2',
        children: [
          jsx(Pill, { children: `${stats.private_repos} private` }),
          jsxs('button', {
            type: 'button',
            disabled: isFetching,
            className: 'inline-flex items-center gap-1.5 rounded border border-(--ui-stroke-secondary) px-2.5 py-1.5 text-xs hover:border-(--ui-accent) disabled:opacity-50',
            onClick: onRefresh,
            children: [jsx(Codicon, { name: isFetching ? 'loading' : 'refresh' }), isFetching ? 'Refreshing' : 'Refresh']
          })
        ]
      })
    ]
  })
}

function RepoRow({ repo, selected, onSelect }) {
  return jsxs('button', {
    type: 'button',
    onClick: () => onSelect(repo.full_name),
    className: cx(
      'w-full border-b border-(--ui-stroke-secondary) px-3 py-3 text-left transition-colors',
      selected ? 'bg-(--ui-bg-tertiary)' : 'hover:bg-(--ui-bg-secondary)'
    ),
    children: [
      jsxs('div', {
        className: 'flex items-start justify-between gap-2',
        children: [
          jsxs('div', {
            className: 'min-w-0',
            children: [
              jsx('div', { className: 'truncate text-sm font-medium', children: repo.name }),
              jsx('div', { className: 'mt-0.5 truncate text-[0.6875rem] text-(--ui-text-quaternary)', children: repo.full_name })
            ]
          }),
          jsx(Pill, { accent: selected, children: repo.visibility })
        ]
      }),
      jsx('div', {
        className: 'mt-2 line-clamp-2 min-h-8 text-xs leading-4 text-(--ui-text-secondary)',
        children: repo.description || 'No description'
      }),
      jsxs('div', {
        className: 'mt-2 flex flex-wrap items-center gap-3 text-[0.6875rem] text-(--ui-text-tertiary)',
        children: [
          repo.language ? jsx(IconText, { icon: 'symbol-color', children: repo.language }) : null,
          jsx(IconText, { icon: 'star-full', children: formatNumber(repo.stars) }),
          jsx(IconText, { icon: 'repo-forked', children: formatNumber(repo.forks) }),
          jsx('span', { className: 'ml-auto', children: timeAgo(repo.pushed_at || repo.updated_at) })
        ]
      })
    ]
  })
}

function RepoList({ repos, selected, onSelect }) {
  const [search, setSearch] = useState('')
  const [visibility, setVisibility] = useState('all')
  const [sort, setSort] = useState('updated')
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const items = repos.filter((repo) => {
      const visibilityMatch = visibility === 'all' || repo.visibility === visibility
      const searchMatch = !needle || `${repo.full_name} ${repo.description} ${repo.language || ''}`.toLowerCase().includes(needle)
      return visibilityMatch && searchMatch
    })
    return [...items].sort((a, b) => {
      if (sort === 'stars') return b.stars - a.stars
      if (sort === 'name') return a.full_name.localeCompare(b.full_name)
      return new Date(b.pushed_at || b.updated_at) - new Date(a.pushed_at || a.updated_at)
    })
  }, [repos, search, visibility, sort])

  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col border-r border-(--ui-stroke-secondary)',
    children: [
      jsxs('div', {
        className: 'space-y-2 border-b border-(--ui-stroke-secondary) p-3',
        children: [
          jsxs('div', {
            className: 'flex items-center gap-2 rounded border border-(--ui-stroke-secondary) px-2.5',
            children: [
              jsx(Codicon, { name: 'search' }),
              jsx('input', {
                value: search,
                onChange: (event) => setSearch(event.target.value),
                placeholder: 'Search repositories',
                className: 'h-8 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-(--ui-text-quaternary)'
              })
            ]
          }),
          jsxs('div', {
            className: 'flex gap-2',
            children: [
              jsx(ThemeSelect, {
                value: visibility,
                onValueChange: setVisibility,
                className: 'flex-1',
                options: [
                  { value: 'all', label: 'All visibility' },
                  { value: 'public', label: 'Public' },
                  { value: 'private', label: 'Private' }
                ]
              }),
              jsx(ThemeSelect, {
                value: sort,
                onValueChange: setSort,
                className: 'flex-1',
                options: [
                  { value: 'updated', label: 'Recently pushed' },
                  { value: 'stars', label: 'Most stars' },
                  { value: 'name', label: 'Name' }
                ]
              })
            ]
          }),
          jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-quaternary)', children: `${filtered.length} of ${repos.length} repositories` })
        ]
      }),
      filtered.length
        ? jsx('div', {
            className: 'min-h-0 flex-1 overflow-y-auto',
            children: filtered.map((repo) => jsx(RepoRow, { repo, selected: selected === repo.full_name, onSelect, key: repo.id }))
          })
        : jsx(EmptyState, { title: 'No repositories match', description: 'Try a different search or visibility filter.' })
    ]
  })
}

function LanguageBar({ languages }) {
  const entries = Object.entries(languages || {}).sort((a, b) => b[1] - a[1])
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0)
  if (!total) return null
  return jsxs('div', {
    children: [
      jsx('div', {
        className: 'flex h-1.5 overflow-hidden rounded-full bg-(--ui-bg-tertiary)',
        children: entries.map(([name, bytes], index) =>
          jsx('div', {
            title: `${name} ${Math.round((bytes / total) * 100)}%`,
            style: {
              width: `${(bytes / total) * 100}%`,
              background: index === 0 ? 'var(--ui-accent)' : `color-mix(in srgb, var(--ui-accent) ${Math.max(25, 75 - index * 12)}%, var(--ui-stroke-secondary))`
            }
          }, name)
        )
      }),
      jsx('div', {
        className: 'mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.6875rem] text-(--ui-text-tertiary)',
        children: entries.slice(0, 6).map(([name, bytes]) => jsx('span', { children: `${name} ${Math.round((bytes / total) * 100)}%` }, name))
      })
    ]
  })
}

function RepoContent({ repo, contents, readmeHtml }) {
  const [filesOpen, setFilesOpen] = useState(false)
  const [readmeOpen, setReadmeOpen] = useState(false)
  const readmeCss = `<style>
    .github-studio-readme { color: var(--ui-text-primary); font-size: 13px; line-height: 1.6; }
    .github-studio-readme h1, .github-studio-readme h2 { margin: 20px 0 10px; padding-bottom: 7px; border-bottom: 1px solid var(--ui-stroke-secondary); font-weight: 600; }
    .github-studio-readme h1 { font-size: 1.5rem; } .github-studio-readme h2 { font-size: 1.2rem; }
    .github-studio-readme h3 { margin: 16px 0 8px; font-size: 1rem; font-weight: 600; }
    .github-studio-readme p, .github-studio-readme ul, .github-studio-readme ol, .github-studio-readme pre { margin: 10px 0; }
    .github-studio-readme ul, .github-studio-readme ol { padding-left: 24px; }
    .github-studio-readme a { color: var(--ui-accent); text-decoration: none; }
    .github-studio-readme code { border-radius: 4px; background: var(--ui-bg-tertiary); padding: 2px 5px; }
    .github-studio-readme pre { overflow: auto; border: 1px solid var(--ui-stroke-secondary); border-radius: 6px; background: var(--ui-bg-secondary); padding: 12px; }
    .github-studio-readme pre code { padding: 0; background: transparent; }
    .github-studio-readme img { max-width: 100%; height: auto; }
    .github-studio-readme svg.anchor { display: none; }
  </style>`
  const readmeCsp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src 'none'; media-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`
  return jsxs('div', {
    className: 'mt-6 space-y-3',
    children: [
      jsx('div', {
        className: 'rounded-md border border-(--ui-stroke-secondary)',
        children: [
          jsxs('button', {
            type: 'button',
            'aria-expanded': filesOpen,
            onClick: () => setFilesOpen((open) => !open),
            className: 'flex w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-left text-xs font-medium hover:bg-(--ui-bg-secondary)',
            children: [jsx(Codicon, { name: filesOpen ? 'chevron-down' : 'chevron-right' }), jsx(Codicon, { name: 'list-tree' }), ` Files on ${repo.default_branch || 'main'} (${contents.length})`]
          }),
          filesOpen && contents.length
            ? jsx('div', {
                className: 'divide-y divide-(--ui-stroke-secondary) border-t border-(--ui-stroke-secondary)',
                children: contents.map((item) =>
                  jsxs('button', {
                    type: 'button',
                    onClick: () => openExternal(item.url),
                    className: 'flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-(--ui-bg-secondary)',
                    children: [
                      jsx(Codicon, { name: item.type === 'dir' ? 'folder' : 'file' }),
                      jsx('span', { className: 'min-w-0 flex-1 truncate', children: item.name }),
                      item.type === 'file' ? jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-quaternary)', children: `${formatNumber(item.size)} B` }) : null
                    ]
                  }, item.path)
                )
              })
            : filesOpen ? jsx('div', { className: 'border-t border-(--ui-stroke-secondary) p-3 text-xs text-(--ui-text-quaternary)', children: 'No root files available.' }) : null
        ]
      }),
      readmeHtml ? jsx('div', {
        className: 'rounded-md border border-(--ui-stroke-secondary)',
        children: [
          jsxs('button', {
            type: 'button',
            'aria-expanded': readmeOpen,
            onClick: () => setReadmeOpen((open) => !open),
            className: 'flex w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-left text-xs font-medium hover:bg-(--ui-bg-secondary)',
            children: [jsx(Codicon, { name: readmeOpen ? 'chevron-down' : 'chevron-right' }), jsx(Codicon, { name: 'book' }), ' README.md']
          }),
          readmeOpen ? jsx('iframe', {
            title: `${repo.full_name} README`,
            sandbox: '',
            referrerPolicy: 'no-referrer',
            srcDoc: readmeCsp + readmeCss + readmeHtml,
            className: 'block h-[600px] w-full border-0 border-t border-(--ui-stroke-secondary)',
            style: { background: 'var(--ui-bg-primary)' }
          }) : null
        ]
      }) : null
    ]
  })
}

function RepoDetail({ fullName }) {
  const query = useRepoDetail(fullName)
  if (!fullName) return jsx(EmptyState, { title: 'Select a repository', description: 'Choose a repository to inspect its details.' })
  if (query.isLoading) return jsx('div', { className: 'space-y-3 p-5', children: [1, 2, 3, 4].map((key) => jsx(Skeleton, { className: 'h-12', key })) })
  if (query.error) return jsx(ErrorState, { title: 'Could not load repository', description: query.error.message, onRetry: () => query.refetch() })

  const { repo, languages, commits, pulls, contents = [], readme_html: readmeHtml = '', partial_errors: partialErrors } = query.data
  return jsxs('div', {
    className: 'h-full min-h-0 overflow-y-auto p-5',
    children: [
      jsxs('div', {
        className: 'flex flex-wrap items-start justify-between gap-3',
        children: [
          jsxs('div', {
            className: 'min-w-0',
            children: [
              jsx('div', { className: 'text-lg font-semibold', children: repo.full_name }),
              jsx('p', { className: 'mt-1 max-w-2xl text-sm leading-5 text-(--ui-text-secondary)', children: repo.description || 'No description provided.' })
            ]
          }),
          jsxs('button', {
            type: 'button',
            onClick: () => openExternal(repo.url),
            className: 'inline-flex items-center gap-1.5 rounded border border-(--ui-stroke-secondary) px-3 py-1.5 text-xs hover:border-(--ui-accent)',
            children: [jsx(Codicon, { name: 'github' }), 'Open on GitHub', jsx(Codicon, { name: 'link-external' })]
          })
        ]
      }),
      jsx('div', {
        className: 'mt-4 flex flex-wrap items-center rounded-md border border-(--ui-stroke-secondary) px-1 py-2 text-(--ui-text-secondary)',
        children: [
          jsx(MiniStat, { label: 'stars', value: repo.stars, icon: 'star-full' }),
          jsx(MiniStat, { label: 'forks', value: repo.forks, icon: 'repo-forked' }),
          jsx(MiniStat, { label: 'open issues', value: repo.open_issues, icon: 'issues' }),
          jsx(MiniStat, { label: 'KB', value: repo.size_kb, icon: 'database' })
        ]
      }),
      jsxs('div', {
        className: 'mt-4 flex flex-wrap gap-2',
        children: [
          jsx(Pill, { accent: true, children: repo.visibility }),
          repo.default_branch ? jsx(Pill, { children: `branch: ${repo.default_branch}` }) : null,
          repo.license ? jsx(Pill, { children: repo.license }) : null,
          repo.archived ? jsx(Pill, { children: 'archived' }) : null,
          repo.fork ? jsx(Pill, { children: 'fork' }) : null,
          ...(repo.topics || []).slice(0, 6).map((topic) => jsx(Pill, { children: topic }, topic))
        ]
      }),
      jsx('section', {
        className: 'mt-6',
        children: jsxs('div', {
          children: [
            jsx('h3', { className: 'mb-2 text-xs font-semibold uppercase tracking-wide text-(--ui-text-tertiary)', children: 'Languages' }),
            jsx(LanguageBar, { languages })
          ]
        })
      }),
      jsx(RepoContent, { repo, contents, readmeHtml, key: repo.full_name }),
      jsx('section', {
        className: 'mt-6',
        children: jsxs('div', {
          children: [
            jsx('h3', { className: 'mb-2 text-xs font-semibold uppercase tracking-wide text-(--ui-text-tertiary)', children: 'Recent commits' }),
            commits.length
              ? jsx('div', {
                  className: 'divide-y divide-(--ui-stroke-secondary) rounded-md border border-(--ui-stroke-secondary)',
                  children: commits.map((commit) =>
                    jsxs('button', {
                      type: 'button',
                      onClick: () => openExternal(commit.url),
                      className: 'flex w-full items-start gap-3 p-3 text-left hover:bg-(--ui-bg-secondary)',
                      children: [
                        jsx('code', { className: 'shrink-0 text-[0.6875rem] text-(--ui-accent)', children: commit.sha }),
                        jsxs('span', {
                          className: 'min-w-0 flex-1',
                          children: [
                            jsx('span', { className: 'block truncate text-xs', children: commit.message }),
                            jsx('span', { className: 'mt-0.5 block text-[0.6875rem] text-(--ui-text-quaternary)', children: `${commit.author} · ${timeAgo(commit.date)}` })
                          ]
                        })
                      ]
                    }, commit.sha)
                  )
                })
              : jsx('p', { className: 'text-xs text-(--ui-text-quaternary)', children: 'No commit data available.' })
          ]
        })
      }),
      jsx('section', {
        className: 'mt-6',
        children: jsxs('div', {
          children: [
            jsx('h3', { className: 'mb-2 text-xs font-semibold uppercase tracking-wide text-(--ui-text-tertiary)', children: `Open pull requests (${pulls.length})` }),
            pulls.length
              ? jsx('div', {
                  className: 'divide-y divide-(--ui-stroke-secondary) rounded-md border border-(--ui-stroke-secondary)',
                  children: pulls.map((pull) =>
                    jsxs('button', {
                      type: 'button',
                      onClick: () => openExternal(pull.url),
                      className: 'flex w-full items-center gap-3 p-3 text-left hover:bg-(--ui-bg-secondary)',
                      children: [
                        jsx(Codicon, { name: pull.draft ? 'git-pull-request-draft' : 'git-pull-request' }),
                        jsxs('span', {
                          className: 'min-w-0 flex-1',
                          children: [
                            jsx('span', { className: 'block truncate text-xs', children: `#${pull.number} ${pull.title}` }),
                            jsx('span', { className: 'block text-[0.6875rem] text-(--ui-text-quaternary)', children: `${pull.author} · ${timeAgo(pull.updated_at)}` })
                          ]
                        })
                      ]
                    }, pull.number)
                  )
                })
              : jsx('p', { className: 'text-xs text-(--ui-text-quaternary)', children: 'No open pull requests.' })
          ]
        })
      }),
      partialErrors?.length
        ? jsx('p', { className: 'mt-5 text-[0.6875rem] text-(--ui-text-quaternary)', children: 'Some GitHub detail sources were unavailable; the rest of the page is current.' })
        : null
    ]
  })
}

const activityIcon = (type) => ({
  PushEvent: 'repo-push', PullRequestEvent: 'git-pull-request', IssuesEvent: 'issues',
  IssueCommentEvent: 'comment', CreateEvent: 'add', DeleteEvent: 'trash',
  WatchEvent: 'star-full', ForkEvent: 'repo-forked', ReleaseEvent: 'tag'
}[type] || 'pulse')

function ActivityList({ items, error, embedded = false }) {
  return jsxs('div', {
    className: embedded ? 'mt-7' : 'h-full min-h-0 overflow-y-auto p-5',
    children: [
      jsxs('div', {
        className: 'mb-4 flex items-end justify-between gap-3',
        children: [
          jsxs('div', { children: [
            jsx('h2', { className: 'text-base font-semibold', children: 'Recent public activity' }),
            jsx('p', { className: 'mt-1 text-xs text-(--ui-text-tertiary)', children: 'GitHub public events can appear after a short publication delay.' })
          ] }),
          jsx(Pill, { children: `${items.length} events` })
        ]
      }),
      error ? jsx('div', { className: 'mb-3 rounded border border-(--ui-stroke-secondary) p-3 text-xs text-(--ui-text-secondary)', children: error }) : null,
      items.length
        ? jsx('div', {
            className: 'divide-y divide-(--ui-stroke-secondary) rounded-md border border-(--ui-stroke-secondary)',
            children: items.map((item) =>
              jsxs('button', {
                type: 'button',
                onClick: () => openExternal(item.url),
                className: 'flex w-full items-start gap-3 p-3 text-left hover:bg-(--ui-bg-secondary)',
                children: [
                  jsx('span', { className: 'mt-0.5 text-(--ui-accent)', children: jsx(Codicon, { name: activityIcon(item.type) }) }),
                  jsxs('span', {
                    className: 'min-w-0 flex-1',
                    children: [
                      jsx('span', { className: 'block text-xs font-medium', children: item.summary }),
                      jsx('span', { className: 'mt-0.5 block truncate text-xs text-(--ui-text-secondary)', children: item.target || item.repo }),
                      jsx('span', { className: 'mt-1 block text-[0.6875rem] text-(--ui-text-quaternary)', children: `${item.repo} · ${timeAgo(item.created_at)}` })
                    ]
                  }),
                  jsx(Codicon, { name: 'chevron-right' })
                ]
              }, item.id)
            )
          })
        : jsx(EmptyState, { title: 'No recent public activity', description: 'Your repositories are still available in the Repositories tab.' })
    ]
  })
}

function ContributionGraph({ activity, activityError }) {
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  const [hovered, setHovered] = useState(null)
  const query = useContributions(year)
  const levels = [
    'var(--ui-bg-tertiary)',
    'color-mix(in srgb, var(--ui-accent) 30%, var(--ui-bg-tertiary))',
    'color-mix(in srgb, var(--ui-accent) 50%, var(--ui-bg-tertiary))',
    'color-mix(in srgb, var(--ui-accent) 72%, var(--ui-bg-tertiary))',
    'var(--ui-accent)'
  ]

  if (query.isLoading) return jsx(LoadingPage, {})
  if (query.error) return jsx(ErrorState, { title: 'Could not load contributions', description: query.error.message, onRetry: () => query.refetch() })

  const days = query.data?.days || []
  const leading = days.length ? new Date(`${days[0].date}T00:00:00Z`).getUTCDay() : 0
  const cells = [...Array(leading).fill(null), ...days]
  return jsxs('div', {
    className: 'h-full min-h-0 overflow-y-auto p-5',
    children: [
      jsxs('div', {
        className: 'flex flex-wrap items-end justify-between gap-3',
        children: [
          jsxs('div', {
            children: [
              jsx('div', { className: 'text-2xl font-semibold tabular-nums', children: formatNumber(query.data.total) }),
              jsx('div', { className: 'text-xs text-(--ui-text-tertiary)', children: `contributions in ${year}` })
            ]
          }),
          jsx(ThemeSelect, {
            value: year,
            onValueChange: (value) => setYear(Number(value)),
            className: 'w-24',
            options: [0, 1, 2, 3].map((offset) => ({ value: currentYear - offset, label: String(currentYear - offset) }))
          })
        ]
      }),
      jsxs('div', {
        className: 'mt-5 rounded-md border border-(--ui-stroke-secondary) p-4',
        children: [
          jsx('div', {
            className: 'overflow-x-auto pb-2',
            children: jsx('div', {
              role: 'img',
              'aria-label': `${query.data.total} GitHub contributions in ${year}`,
              style: {
                display: 'grid',
                gridTemplateRows: 'repeat(7, 11px)',
                gridAutoFlow: 'column',
                gridAutoColumns: '11px',
                gap: '3px',
                width: 'max-content'
              },
              children: cells.map((day, index) =>
                jsx('span', {
                  'aria-label': day ? (day.label || `${day.count} contributions on ${day.date}`) : undefined,
                  onMouseEnter: day ? (event) => setHovered({ day, x: event.clientX, y: event.clientY }) : undefined,
                  onMouseMove: day ? (event) => setHovered({ day, x: event.clientX, y: event.clientY }) : undefined,
                  onMouseLeave: day ? () => setHovered(null) : undefined,
                  style: {
                    width: '11px',
                    height: '11px',
                    borderRadius: '2px',
                    background: day ? levels[day.level] : 'transparent',
                    border: day && day.level === 0 ? '1px solid var(--ui-stroke-secondary)' : 'none'
                  }
                }, day?.date || `blank-${index}`)
              )
            })
          }),
          hovered ? jsx('div', {
            role: 'tooltip',
            style: {
              position: 'fixed',
              left: `${hovered.x + 12}px`,
              top: `${hovered.y - 38}px`,
              zIndex: 1000,
              pointerEvents: 'none',
              background: 'var(--ui-bg-elevated, var(--ui-bg-secondary))',
              color: 'var(--ui-text-primary)',
              border: '1px solid var(--ui-stroke-secondary)',
              borderRadius: '5px',
              padding: '6px 9px',
              boxShadow: '0 6px 20px color-mix(in srgb, var(--ui-bg-primary) 75%, transparent)'
            },
            className: 'text-xs',
            children: hovered.day.label || `${hovered.day.count} contributions on ${hovered.day.date}`
          }) : null,
          jsxs('div', {
            className: 'mt-3 flex items-center justify-end gap-1 text-[0.6875rem] text-(--ui-text-quaternary)',
            children: [
              jsx('span', { className: 'mr-1', children: 'Less' }),
              ...levels.map((color, index) => jsx('span', { style: { width: '11px', height: '11px', borderRadius: '2px', background: color, border: index === 0 ? '1px solid var(--ui-stroke-secondary)' : 'none' } }, index)),
              jsx('span', { className: 'ml-1', children: 'More' })
            ]
          })
        ]
      }),
      jsx('p', { className: 'mt-3 text-[0.6875rem] text-(--ui-text-quaternary)', children: 'Hover any square for its date and contribution count. Data is cached for 10 minutes.' }),
      jsx(ActivityList, { items: activity, error: activityError, embedded: true })
    ]
  })
}

function RepoWorkspace({ repos, selected, onSelect }) {
  const rootRef = useRef(null)
  const [listWidth, setListWidth] = useState(330)
  const beginResize = (event) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = listWidth
    const move = (moveEvent) => {
      const total = rootRef.current?.getBoundingClientRect().width || 900
      setListWidth(Math.max(240, Math.min(total - 360, startWidth + moveEvent.clientX - startX)))
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }
  return jsxs('div', {
    ref: rootRef,
    className: 'flex min-h-0 flex-1',
    children: [
      jsx('div', { className: 'min-h-0 shrink-0', style: { width: `${listWidth}px` }, children: jsx(RepoList, { repos, selected, onSelect }) }),
      jsx('div', {
        role: 'separator',
        'aria-label': 'Resize repository list and details',
        'aria-orientation': 'vertical',
        onPointerDown: beginResize,
        className: 'group relative w-1 shrink-0 cursor-col-resize bg-(--ui-stroke-secondary) hover:bg-(--ui-accent)',
        children: jsx('div', { className: 'absolute inset-y-0 -left-1 -right-1' })
      }),
      jsx('div', { className: 'min-h-0 min-w-0 flex-1', children: jsx(RepoDetail, { fullName: selected }) })
    ]
  })
}

function LoadingPage() {
  return jsx('div', {
    className: 'space-y-3 p-5',
    children: [1, 2, 3, 4, 5].map((key) => jsx(Skeleton, { className: key === 1 ? 'h-16' : 'h-12', key }))
  })
}

function GitHubPage() {
  const viewport = useValue(host.state.viewport)
  const query = useOverview()
  const [tab, setTab] = useState('repos')
  const [selected, setSelected] = useState('')

  useEffect(() => {
    if (!selected && query.data?.repos?.length) setSelected(query.data.repos[0].full_name)
  }, [query.data, selected])

  if (query.isLoading) return jsx(LoadingPage, {})
  if (query.error) {
    return jsx('div', {
      className: 'flex h-full items-center justify-center p-5',
      children: jsx(ErrorState, {
        title: 'GitHub Studio could not connect',
        description: `${query.error.message}. Confirm the GitHub CLI is authenticated and the github-studio backend plugin is enabled.`,
        onRetry: () => query.refetch()
      })
    })
  }

  const { profile, stats, repos, activity, activity_error: activityError, fetched_at: fetchedAt } = query.data
  const compact = viewport?.narrow || viewport?.width < 900
  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col',
    children: [
      jsx(ProfileHeader, {
        profile,
        stats,
        isFetching: query.isFetching,
        onRefresh: refreshAll
      }),
      jsx('div', {
        className: 'flex flex-wrap items-center gap-y-1 border-b border-(--ui-stroke-secondary) px-1 py-1.5 text-(--ui-text-secondary)',
        children: [
          jsx(MiniStat, { label: 'repos', value: stats.total_repos, icon: 'repo' }),
          jsx(MiniStat, { label: 'private', value: stats.private_repos, icon: 'lock' }),
          jsx(MiniStat, { label: 'starred', value: stats.starred, icon: 'star-full' }),
          jsx(MiniStat, { label: 'stars received', value: stats.stars_received, icon: 'sparkle' }),
          jsx(MiniStat, { label: 'followers', value: profile.followers, icon: 'people' })
        ]
      }),
      jsxs('div', {
        className: 'flex items-center gap-1 border-b border-(--ui-stroke-secondary) px-4',
        children: [
          jsx('button', {
            type: 'button',
            onClick: () => setTab('repos'),
            className: cx('border-b-2 px-3 py-2 text-xs', tab === 'repos' ? 'border-(--ui-accent) text-(--ui-text-primary)' : 'border-transparent text-(--ui-text-tertiary)'),
            children: 'Repositories'
          }),
          jsx('button', {
            type: 'button',
            onClick: () => setTab('contributions'),
            className: cx('border-b-2 px-3 py-2 text-xs', tab === 'contributions' ? 'border-(--ui-accent) text-(--ui-text-primary)' : 'border-transparent text-(--ui-text-tertiary)'),
            children: 'Contributions'
          }),
          jsx('span', { className: 'ml-auto text-[0.6875rem] text-(--ui-text-quaternary)', children: `Updated ${timeAgo(fetchedAt)}` })
        ]
      }),
      tab === 'contributions'
        ? jsx('div', { className: 'min-h-0 flex-1', children: jsx(ContributionGraph, { activity, activityError }) })
        : compact
          ? jsxs('div', {
              className: 'grid min-h-0 flex-1 grid-rows-[minmax(220px,42%)_1fr]',
              children: [
                jsx('div', { className: 'min-h-0 border-b border-(--ui-stroke-secondary)', children: jsx(RepoList, { repos, selected, onSelect: setSelected }) }),
                jsx('div', { className: 'min-h-0', children: jsx(RepoDetail, { fullName: selected }) })
              ]
            })
          : jsx(RepoWorkspace, { repos, selected, onSelect: setSelected })
    ]
  })
}

function StatusItem() {
  const query = useOverview()
  const count = query.data?.stats?.total_repos
  return jsxs('button', {
    type: 'button',
    className: 'inline-flex items-center gap-1.5 px-1.5 text-[0.6875rem] text-(--ui-text-tertiary) hover:text-(--ui-text-primary)',
    onClick: () => host.navigate(ROUTE),
    title: 'Open GitHub Studio',
    children: [jsx(Codicon, { name: 'github' }), query.isLoading ? 'GitHub' : `${count ?? 0} repos`]
  })
}

export default {
  id: PLUGIN_ID,
  name: 'GitHub Studio',
  defaultEnabled: false,
  register(ctx) {
    pluginContext = ctx
    ctx.registerMany([
      {
        id: 'page',
        area: ROUTES_AREA,
        data: { path: ROUTE },
        render: () => jsx(GitHubPage, {})
      },
      {
        id: 'nav',
        area: SIDEBAR_NAV_AREA,
        data: { path: ROUTE, label: 'GitHub', codicon: 'github' }
      },
      {
        id: 'status',
        area: STATUSBAR_AREAS.right,
        order: 115,
        render: () => jsx(StatusItem, {})
      },
      {
        id: 'open',
        area: PALETTE_AREA,
        data: {
          id: 'github-studio.open',
          label: 'GitHub Studio: Open dashboard',
          keywords: ['github', 'repositories', 'activity'],
          run: () => host.navigate(ROUTE)
        }
      },
      {
        id: 'refresh',
        area: PALETTE_AREA,
        data: {
          id: 'github-studio.refresh',
          label: 'GitHub Studio: Refresh data',
          keywords: ['github', 'refresh'],
          run: () => {
            host.notify({ kind: 'info', message: 'Refreshing GitHub Studio…' })
            void refreshAll()
              .then(() => host.notify({ kind: 'success', message: 'GitHub Studio refreshed.' }))
              .catch((error) => host.notify({ kind: 'error', message: `GitHub Studio refresh failed: ${error.message}` }))
          }
        }
      }
    ])
  }
}
