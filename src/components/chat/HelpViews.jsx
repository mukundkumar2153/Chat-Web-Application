import { useState, useRef, useEffect } from 'react'
import {
  Search, ChevronDown, ChevronUp, ThumbsUp, ThumbsDown, Mail, Copy, Check,
  ExternalLink, ShieldCheck, Lock, Send, HelpCircle, FileText, Printer, X, Download,
} from 'lucide-react'
import {
  SUPPORT_EMAIL,
  FAQ_CATEGORIES,
  FAQ_ITEMS,
  SECURITY_HIGHLIGHTS,
  PRIVACY_POLICY_SECTIONS,
} from '../../data/helpContent'

export function FaqView({ onOpenContact }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [openIds, setOpenIds] = useState(() => new Set([FAQ_ITEMS[0].id]))
  const [feedback, setFeedback] = useState({}) // id -> 'up' | 'down'

  const filtered = FAQ_ITEMS.filter(item => {
    const matchesCat = category === 'All' || item.category === category
    const q = query.trim().toLowerCase()
    if (!q) return matchesCat
    return matchesCat && (
      item.question.toLowerCase().includes(q) ||
      item.answer.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    )
  })

  function toggleItem(id) {
    setOpenIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allExpanded = filtered.length > 0 && filtered.every(i => openIds.has(i.id))

  function toggleExpandAll() {
    if (allExpanded) {
      setOpenIds(new Set())
    } else {
      setOpenIds(new Set(filtered.map(i => i.id)))
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header & Search */}
      <div className="settings-section" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HelpCircle size={18} color="var(--accent)" />
            <span style={{ fontWeight: 700, fontSize: 15 }}>Frequently Asked Questions</span>
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', background: 'var(--bg-elevated)', padding: '3px 8px', borderRadius: 12 }}>
            {filtered.length} / {FAQ_ITEMS.length}
          </span>
        </div>

        <div className="search-input-wrap" style={{ marginBottom: 12 }}>
          <Search size={14} color="var(--text-muted)" />
          <input
            placeholder="Search encryption, QR linking, Drive backup, calls..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            style={{ fontSize: 13 }}
          />
          {query && (
            <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => setQuery('')}>
              <X size={13} />
            </button>
          )}
        </div>

        {/* Category Pills */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {FAQ_CATEGORIES.map(cat => {
            const active = category === cat
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                style={{
                  padding: '5px 11px',
                  borderRadius: 16,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
                  background: active ? 'var(--accent)' : 'var(--bg-elevated)',
                  color: active ? 'white' : 'var(--text-secondary)',
                }}
              >
                {cat}
              </button>
            )
          })}
        </div>

        {filtered.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={toggleExpandAll}
              style={{
                background: 'none', border: 'none', color: 'var(--accent)',
                fontSize: 12, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          </div>
        )}
      </div>

      {/* FAQ Accordion List */}
      <div className="settings-section" style={{ padding: '6px 12px' }}>
        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--text-muted)', fontSize: 13 }}>
            No matching questions found. Try another keyword or contact support below.
          </div>
        ) : (
          filtered.map((item, idx) => {
            const isOpen = openIds.has(item.id)
            const vote = feedback[item.id]
            return (
              <div
                key={item.id}
                style={{
                  borderBottom: idx < filtered.length - 1 ? '1px solid var(--border)' : 'none',
                  padding: '12px 4px',
                }}
              >
                <div
                  onClick={() => toggleItem(item.id)}
                  style={{
                    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
                    gap: 10, cursor: 'pointer',
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <span style={{
                      display: 'inline-block', fontSize: 10, fontWeight: 700,
                      textTransform: 'uppercase', letterSpacing: 0.4,
                      color: 'var(--accent)', marginBottom: 4,
                    }}>
                      {item.category}
                    </span>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4 }}>
                      {item.question}
                    </div>
                  </div>
                  <div style={{ color: 'var(--text-muted)', marginTop: 14, flexShrink: 0 }}>
                    {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </div>
                </div>

                {isOpen && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{
                      fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6,
                      background: 'var(--bg-elevated)', padding: '10px 12px', borderRadius: 10,
                    }}>
                      {item.answer}
                    </div>
                    <div style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      marginTop: 8, fontSize: 11, color: 'var(--text-muted)',
                    }}>
                      <span>Was this helpful?</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => setFeedback(p => ({ ...p, [item.id]: 'up' }))}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 4,
                            padding: '3px 8px', borderRadius: 8, cursor: 'pointer', fontSize: 11,
                            border: '1px solid var(--border)',
                            background: vote === 'up' ? 'rgba(34, 212, 143, 0.16)' : 'transparent',
                            color: vote === 'up' ? 'var(--online)' : 'var(--text-muted)',
                          }}
                        >
                          <ThumbsUp size={11} /> Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setFeedback(p => ({ ...p, [item.id]: 'down' }))}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 4,
                            padding: '3px 8px', borderRadius: 8, cursor: 'pointer', fontSize: 11,
                            border: '1px solid var(--border)',
                            background: vote === 'down' ? 'rgba(255, 84, 112, 0.16)' : 'transparent',
                            color: vote === 'down' ? 'var(--danger)' : 'var(--text-muted)',
                          }}
                        >
                          <ThumbsDown size={11} /> No
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Contact CTA */}
      <div className="settings-section" style={{ padding: '14px 16px', textAlign: 'center' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Still have a question?</div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
          Reach out directly via Gmail and we will be happy to help.
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={onOpenContact}
          style={{ width: 'auto', padding: '8px 18px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <Mail size={14} /> Contact Support
        </button>
      </div>
    </div>
  )
}

export function ContactUsView({ user, profile, encryptionStatus }) {
  const topics = ['Bug Report', 'Feature Request', 'Encryption & Backup', 'Account & Login', 'General Feedback']
  const priorities = ['Low', 'Normal', 'Urgent']

  const [topic, setTopic] = useState('Bug Report')
  const [priority, setPriority] = useState('Normal')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true)
  const [copiedEmail, setCopiedEmail] = useState(false)
  const [copiedMsg, setCopiedMsg] = useState(false)
  const [sentNotice, setSentNotice] = useState('')

  function buildEmailContent() {
    const finalSubject = `[WaveChat ${topic}${priority === 'Urgent' ? ' - URGENT' : ''}] ${subject.trim() || 'Support Inquiry'}`
    const lines = [
      `Category: ${topic}`,
      `Priority: ${priority}`,
      `From: ${profile?.display_name || 'WaveChat User'} (${user?.email || 'Not signed in'})`,
      '',
      message.trim() || '(Describe your issue or feedback here)',
    ]

    if (includeDiagnostics) {
      lines.push(
        '',
        '--- Non-Sensitive App Diagnostics ---',
        'App Version: WaveChat v2.0.0',
        `Theme: ${localStorage.getItem('wavechat_theme') || 'default'}`,
        `Encryption Status: ${encryptionStatus || 'unknown'}`,
        `Browser: ${navigator.userAgent}`,
        `Timestamp: ${new Date().toISOString()}`
      )
    }

    return { finalSubject, body: lines.join('\n') }
  }

  function handleOpenGmail() {
    const { finalSubject, body } = buildEmailContent()
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(finalSubject)}&body=${encodeURIComponent(body)}`
    window.open(gmailUrl, '_blank', 'noopener,noreferrer')
    setSentNotice('Gmail compose opened in a new tab! Click Send in Gmail to deliver your message.')
  }

  function handleOpenMailto() {
    const { finalSubject, body } = buildEmailContent()
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(finalSubject)}&body=${encodeURIComponent(body)}`
    setSentNotice('Default email client opened with your pre-filled message.')
  }

  function handleCopyEmail() {
    navigator.clipboard.writeText(SUPPORT_EMAIL).then(() => {
      setCopiedEmail(true)
      setTimeout(() => setCopiedEmail(false), 2000)
    }).catch(() => {})
  }

  function handleCopyFullMessage() {
    const { finalSubject, body } = buildEmailContent()
    const text = `To: ${SUPPORT_EMAIL}\nSubject: ${finalSubject}\n\n${body}`
    navigator.clipboard.writeText(text).then(() => {
      setCopiedMsg(true)
      setTimeout(() => setCopiedMsg(false), 2000)
    }).catch(() => {})
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Direct Email Card */}
      <div className="settings-section" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 38, height: 38, borderRadius: 10,
              background: 'var(--accent-dim)', color: 'var(--accent)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Mail size={18} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>WaveChat Support Email</div>
              <div style={{ fontSize: 12, color: 'var(--accent)', fontFamily: 'monospace' }}>{SUPPORT_EMAIL}</div>
            </div>
          </div>

          <button
            type="button"
            className="secondary-btn"
            onClick={handleCopyEmail}
            style={{ fontSize: 12, padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            {copiedEmail ? <Check size={13} color="var(--online)" /> : <Copy size={13} />}
            {copiedEmail ? 'Email Copied' : 'Copy Email'}
          </button>
        </div>
      </div>

      {/* Interactive Feedback / Bug Report Form */}
      <div className="settings-section" style={{ padding: '16px' }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Compose Support Message</div>

        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Topic</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {topics.map(t => {
              const active = topic === t
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTopic(t)}
                  style={{
                    padding: '5px 10px', borderRadius: 14, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: active ? 'var(--accent)' : 'var(--bg-elevated)',
                    color: active ? 'white' : 'var(--text-secondary)',
                  }}
                >
                  {t}
                </button>
              )
            })}
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>Priority</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {priorities.map(p => {
              const active = priority === p
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  style={{
                    flex: 1, padding: '6px 10px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: active ? 'var(--accent-dim)' : 'var(--bg-elevated)',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {p}
                </button>
              )
            })}
          </div>
        </div>

        <div className="form-group" style={{ marginBottom: 12 }}>
          <label className="form-label">Subject</label>
          <input
            className="form-input"
            type="text"
            placeholder="Brief summary of your issue or suggestion"
            value={subject}
            onChange={e => setSubject(e.target.value)}
            maxLength={120}
          />
        </div>

        <div className="form-group" style={{ marginBottom: 12 }}>
          <label className="form-label">Message / Details</label>
          <textarea
            className="form-input"
            rows={5}
            placeholder="Tell us what happened, steps to reproduce, or what feature you'd love to see..."
            value={message}
            onChange={e => setMessage(e.target.value)}
            style={{ resize: 'vertical', lineHeight: 1.5 }}
          />
        </div>

        <label style={{
          display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer',
          fontSize: 12, color: 'var(--text-secondary)', marginBottom: 14,
        }}>
          <input
            type="checkbox"
            checked={includeDiagnostics}
            onChange={e => setIncludeDiagnostics(e.target.checked)}
            style={{ marginTop: 2, accentColor: 'var(--accent)' }}
          />
          <span>
            Include non-sensitive app diagnostics (version, theme, E2EE status, browser info — never private keys or messages).
          </span>
        </label>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="btn-primary"
            onClick={handleOpenGmail}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
          >
            <Send size={15} /> Send via Gmail ({SUPPORT_EMAIL}) <ExternalLink size={13} />
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleOpenMailto}
              style={{ flex: 1, fontSize: 12, padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            >
              <Mail size={14} /> Default Mail App
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleCopyFullMessage}
              style={{ flex: 1, fontSize: 12, padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            >
              {copiedMsg ? <Check size={14} color="var(--online)" /> : <Copy size={14} />}
              {copiedMsg ? 'Copied!' : 'Copy Message'}
            </button>
          </div>
        </div>

        {sentNotice && (
          <div style={{
            marginTop: 12, padding: '10px 12px', borderRadius: 8,
            background: 'var(--accent-dim)', color: 'var(--accent)', fontSize: 12, lineHeight: 1.5,
          }}>
            {sentNotice}
          </div>
        )}
      </div>
    </div>
  )
}

export function PrivacyPolicyView({ onOpenContact }) {
  const [query, setQuery] = useState('')
  const [collapsedIds, setCollapsedIds] = useState(new Set())
  const [readProgress, setReadProgress] = useState(0)
  const containerRef = useRef(null)

  const q = query.trim().toLowerCase()
  const filteredSections = PRIVACY_POLICY_SECTIONS.filter(sec => {
    if (!q) return true
    return (
      sec.title.toLowerCase().includes(q) ||
      sec.summary.toLowerCase().includes(q) ||
      sec.paragraphs.some(p => p.toLowerCase().includes(q))
    )
  })

  function toggleSection(id) {
    setCollapsedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function jumpToSection(id) {
    setCollapsedIds(prev => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    setTimeout(() => {
      document.getElementById(`policy-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 30)
  }

  useEffect(() => {
    const scrollParent = containerRef.current?.closest('.settings-page')
    if (!scrollParent) return
    const onScroll = () => {
      const max = scrollParent.scrollHeight - scrollParent.clientHeight
      if (max > 0) {
        setReadProgress(Math.min(100, Math.round((scrollParent.scrollTop / max) * 100)))
      }
    }
    scrollParent.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => scrollParent.removeEventListener('scroll', onScroll)
  }, [filteredSections.length, collapsedIds.size])

  const allCollapsed = filteredSections.length > 0 && filteredSections.every(s => collapsedIds.has(s.id))

  function toggleAllSections() {
    if (allCollapsed) setCollapsedIds(new Set())
    else setCollapsedIds(new Set(filteredSections.map(s => s.id)))
  }

  function handleDownloadPolicy() {
    const lines = [
      'WAVECHAT PRIVACY & SECURITY POLICY (v2.0)',
      'Effective: December 2026',
      `Support: ${SUPPORT_EMAIL}`,
      '',
      'SECURITY ARCHITECTURE AT A GLANCE',
      ...SECURITY_HIGHLIGHTS.map(h => `- ${h.label}: ${h.value}`),
      '',
      ...PRIVACY_POLICY_SECTIONS.flatMap(sec => [
        sec.title,
        sec.summary,
        '',
        ...sec.paragraphs,
        '',
        '----------------------------------------',
        '',
      ]),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'WaveChat-Privacy-Policy.txt'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div
      ref={containerRef}
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      {/* Sticky Progress + Header */}
      <div className="settings-section" style={{ padding: '14px 16px', position: 'sticky', top: 8, zIndex: 5, boxShadow: 'var(--shadow-md)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} color="var(--online)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>WaveChat Privacy & Security Policy</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Version 2.0 • Effective December 2026 • {PRIVACY_POLICY_SECTIONS.length} Sections
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleDownloadPolicy}
              style={{ fontSize: 12, padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <Download size={13} /> Save .txt
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => window.print()}
              style={{ fontSize: 12, padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <Printer size={13} /> Print / PDF
            </button>
          </div>
        </div>

        {/* Reading progress bar */}
        <div style={{ height: 4, background: 'var(--bg-elevated)', borderRadius: 4, overflow: 'hidden', marginBottom: 10 }}>
          <div style={{ width: `${readProgress}%`, height: '100%', background: 'var(--accent)', transition: 'width 0.15s' }} />
        </div>

        <div className="search-input-wrap" style={{ marginBottom: 8 }}>
          <Search size={14} color="var(--text-muted)" />
          <input
            placeholder="Search policy (e.g. X25519, Google Drive, WebRTC, deletion)..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            style={{ fontSize: 13 }}
          />
          {query && (
            <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => setQuery('')}>
              <X size={13} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
          <span>{readProgress}% read</span>
          <button
            type="button"
            onClick={toggleAllSections}
            style={{ background: 'none', border: 'none', color: 'var(--accent)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
          >
            {allCollapsed ? 'Expand all sections' : 'Collapse all sections'}
          </button>
        </div>
      </div>

      {/* Security At A Glance */}
      <div className="settings-section" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
          <Lock size={14} color="var(--accent)" /> Security Architecture At A Glance
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
          {SECURITY_HIGHLIGHTS.map(item => (
            <div
              key={item.label}
              style={{
                background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                borderRadius: 10, padding: '10px 12px',
              }}
            >
              <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700, marginBottom: 3 }}>
                {item.label}
              </div>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{item.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Interactive Table of Contents */}
      {!q && (
        <div className="settings-section" style={{ padding: '14px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, marginBottom: 10 }}>
            <FileText size={14} color="var(--accent)" /> Table of Contents
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 6 }}>
            {PRIVACY_POLICY_SECTIONS.map(sec => (
              <button
                key={sec.id}
                type="button"
                onClick={() => jumpToSection(sec.id)}
                style={{
                  textAlign: 'left', padding: '6px 10px', borderRadius: 8,
                  background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                  color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}
              >
                {sec.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Full Policy Sections */}
      {filteredSections.length === 0 ? (
        <div className="settings-section" style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
          No policy sections match "{query}".
        </div>
      ) : (
        filteredSections.map(sec => {
          const isCollapsed = collapsedIds.has(sec.id)
          return (
            <div
              key={sec.id}
              id={`policy-${sec.id}`}
              className="settings-section"
              style={{ padding: '16px' }}
            >
              <div
                onClick={() => toggleSection(sec.id)}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  gap: 10, cursor: 'pointer',
                }}
              >
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{sec.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--accent)', marginTop: 2 }}>{sec.summary}</div>
                </div>
                <div style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                  {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </div>
              </div>

              {!isCollapsed && (
                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {sec.paragraphs.map((para, idx) => (
                    <p
                      key={idx}
                      style={{
                        margin: 0, fontSize: 13, color: 'var(--text-secondary)',
                        lineHeight: 1.7,
                      }}
                    >
                      {para}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )
        })
      )}

      {/* Footer CTA */}
      <div className="settings-section" style={{ padding: '16px', textAlign: 'center' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>
          Questions about your data or security?
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
          Contact {SUPPORT_EMAIL} anytime for privacy inquiries or account deletion requests.
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={onOpenContact}
          style={{ width: 'auto', padding: '8px 18px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <Mail size={14} /> Contact Privacy Support
        </button>
      </div>
    </div>
  )
}
