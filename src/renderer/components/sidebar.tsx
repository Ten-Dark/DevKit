import { Layout, PanelLeft, Server, Settings, Blocks, HardDrive } from 'lucide-react'
import { clsx } from 'clsx'

interface SidebarItem {
  id: string
  title: string
  icon: React.ReactElement
}

interface SidebarProps {
  items?: SidebarItem[]
  activeId: string | null
  onSelect: (id: string) => void
}

const DEFAULT_ITEMS: SidebarItem[] = [
  { id: 'home', title: 'Overview', icon: <Layout className="sidebar-item-icon" aria-hidden="true" /> },
  { id: 'services', title: 'Services', icon: <Server className="sidebar-item-icon" aria-hidden="true" /> },
  { id: 'mcp-library', title: 'MCP & Integrations', icon: <Blocks className="sidebar-item-icon" aria-hidden="true" /> },
  { id: 'storage', title: 'Storage', icon: <HardDrive className="sidebar-item-icon" aria-hidden="true" /> },
  { id: 'tools', title: 'Tools', icon: <PanelLeft className="sidebar-item-icon" aria-hidden="true" /> },
  { id: 'settings', title: 'Settings', icon: <Settings className="sidebar-item-icon" aria-hidden="true" /> },
]

const GROUPS: Array<{ title: string; ids: string[] }> = [
  { title: 'Workspace', ids: ['home'] },
  { title: 'Infrastructure', ids: ['services', 'mcp-library', 'storage'] },
  { title: 'Developer tools', ids: ['tools'] },
  { title: 'Preferences', ids: ['settings'] },
]

export function Sidebar({ items = DEFAULT_ITEMS, activeId, onSelect }: SidebarProps) {
  const itemById = new Map(items.map((item) => [item.id, item]))
  const groupedIds = new Set(GROUPS.flatMap((group) => group.ids))
  const ungroupedItems = items.filter((item) => !groupedIds.has(item.id))

  return (
    <aside className="sidebar" aria-label="DevKit sidebar">
      <div className="sidebar-brand">
        <div className="sidebar-brand-icon"><Layout aria-hidden="true" /></div>
        <span className="sidebar-brand-text">DevKit</span>
      </div>
      <nav className="sidebar-nav" aria-label="Primary navigation">
        {GROUPS.map((group) => {
          const groupItems = group.ids.map((id) => itemById.get(id)).filter((item): item is SidebarItem => Boolean(item))
          if (groupItems.length === 0) return null
          return (
            <section className="sidebar-group" key={group.title} aria-label={group.title}>
              <h2 className="sidebar-group-title">{group.title}</h2>
              {groupItems.map((item) => {
                const active = item.id === activeId
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.title}
                    aria-label={item.title}
                    aria-current={active ? 'page' : undefined}
                    className={clsx('sidebar-item', active && 'sidebar-item-active')}
                    onClick={() => onSelect(item.id)}
                  >
                    {item.icon}
                    <span>{item.title}</span>
                  </button>
                )
              })}
            </section>
          )
        })}
        {ungroupedItems.length > 0 && (
          <section className="sidebar-group" aria-label="Other">
            <h2 className="sidebar-group-title">Other</h2>
            {ungroupedItems.map((item) => {
              const active = item.id === activeId
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  aria-label={item.title}
                  aria-current={active ? 'page' : undefined}
                  className={clsx('sidebar-item', active && 'sidebar-item-active')}
                  onClick={() => onSelect(item.id)}
                >
                  {item.icon}
                  <span>{item.title}</span>
                </button>
              )
            })}
          </section>
        )}
      </nav>
      <div className="sidebar-footer">
        <span>Developer Workspace</span>
      </div>
    </aside>
  )
}
