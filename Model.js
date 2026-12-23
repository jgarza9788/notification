// Pure helpers for the Notifications panel. Imported from Panel.qml as
// `import "Model.js" as Model`, and ES5-only so the same file runs under node.

var DAY_MS = 86400000

// Notification text is sender-chosen markup. Strip tags so nothing renders
// as rich text (an <img> would fetch a URL the sender picked).
function plain(text) {
  return String(text || "")
    .replace(/<img[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
}

// Who sent it, for display: the app name, else the desktop id the icon came
// from, shortened to its last component ("com.mitchellh.ghostty" -> "ghostty").
function sender(entry) {
  if (!entry) return ""
  if (entry.app) return String(entry.app)
  var icon = String(entry.appIcon || "")
  if (icon === "" || icon.charAt(0) === "/" || icon.indexOf("://") >= 0) return ""
  var parts = icon.split(".")
  return parts[parts.length - 1]
}

// Case-insensitive substring match over sender, summary and body. Every
// whitespace-separated word must match somewhere.
function matches(entry, query) {
  var q = String(query || "").toLowerCase().trim()
  if (q === "") return true
  var hay = (sender(entry) + " " + String(entry.appIcon || "") + " " +
             plain(entry.summary) + " " + plain(entry.body)).toLowerCase()
  var words = q.split(/\s+/)
  for (var i = 0; i < words.length; i++)
    if (hay.indexOf(words[i]) < 0) return false
  return true
}

function filter(entries, query) {
  var out = []
  for (var i = 0; i < (entries || []).length; i++)
    if (matches(entries[i], query)) out.push(entries[i])
  return out
}

// Heading an entry is grouped under: its sender, else "Other".
function groupOf(entry) {
  return sender(entry) || "Other"
}

// Reorder newest-first entries so each app's notifications sit together.
// Groups are ordered by their newest entry; order within a group is kept.
function groupByApp(entries) {
  var order = []
  var groups = {}
  for (var i = 0; i < (entries || []).length; i++) {
    var name = groupOf(entries[i])
    var id = name.toLowerCase()
    if (!groups.hasOwnProperty(id)) { groups[id] = []; order.push(id) }
    groups[id].push(entries[i])
  }
  var out = []
  for (var g = 0; g < order.length; g++) out = out.concat(groups[order[g]])
  return out
}

// Nerd Font glyph for an app heading, by substring of the lowercased group
// name (first match wins); a bell when nothing fits.
var GROUP_GLYPHS = [
  ["download", "\uf063"],
  ["slack", "\uf198"],
  ["signal", "\uf27a"],
  ["message", "\uf27a"],
  ["mail", "\uf0e0"],
  ["calendar", "\uf073"],
  ["battery", "\uf242"],
  ["update", "\uf021"],
  ["spotify", "\uf1bc"],
  ["firefox", "\uf269"],
  ["screenshot", "\uf030"],
  ["term", "\uf120"],
  ["ghostty", "\uf120"],
  ["kitty", "\uf120"],
  ["alacritty", "\uf120"]
]

function groupGlyph(name) {
  var n = String(name || "").toLowerCase()
  for (var i = 0; i < GROUP_GLYPHS.length; i++)
    if (n.indexOf(GROUP_GLYPHS[i][0]) >= 0) return GROUP_GLYPHS[i][1]
  return "\uf0f3"
}

// Collapse each app's group to its newest entry. `expanded` maps a group id
// (lowercased groupOf) to true for stacks that are open. Takes grouped
// entries (see groupByApp); returns the entries to show and, keyed by
// entry key, how many are hidden behind each collapsed stack's top.
function stack(entries, expanded) {
  var shown = []
  var more = {}
  var seen = {}
  var open = expanded || {}
  var list = entries || []
  for (var i = 0; i < list.length; i++) {
    var id = groupOf(list[i]).toLowerCase()
    if (open[id]) { shown.push(list[i]); continue }
    if (seen[id]) { more[seen[id]]++; continue }
    seen[id] = String(list[i].key)
    more[seen[id]] = 0
    shown.push(list[i])
  }
  return { shown: shown, more: more }
}

var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
var MONTHS = ["January", "February", "March", "April", "May", "June", "July",
              "August", "September", "October", "November", "December"]

// Section heading for a timestamp: Today, Yesterday, a weekday within the
// week, then "17 August" (plus the year when it isn't this year).
function dayOf(timestamp, now) {
  var n = new Date(now)
  var midnight = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()
  var when = new Date(timestamp)
  if (timestamp >= midnight) return "Today"
  if (timestamp >= midnight - DAY_MS) return "Yesterday"
  if (timestamp >= midnight - 6 * DAY_MS) return WEEKDAYS[when.getDay()]
  var label = when.getDate() + " " + MONTHS[when.getMonth()]
  return when.getFullYear() === n.getFullYear() ? label : label + " " + when.getFullYear()
}

function pad2(n) { return n < 10 ? "0" + n : String(n) }

// "now", "4m", then the clock time (the day is in the section heading).
function relativeTime(timestamp, now) {
  var age = Math.max(0, now - timestamp)
  if (age < 60000) return "now"
  if (age < 3600000) return Math.floor(age / 60000) + "m"
  var d = new Date(timestamp)
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes())
}

function wrapIndex(index, count) {
  if (count <= 0) return -1
  return ((index % count) + count) % count
}

function clampIndex(index, count) {
  if (count <= 0) return -1
  return Math.max(0, Math.min(index, count - 1))
}

// An absolute path to an image file, nothing that could be read as an option
// or a URL scheme.
function isSafeImagePath(path) {
  var p = String(path || "")
  return /^\/[^\0\n]*\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(p) && p.indexOf("/../") < 0
}

// The focus helper matches its argument as a regex against window classes,
// so only something shaped like a plain name is allowed through.
function isPlainAppName(name) {
  return /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/.test(String(name || ""))
}

// Window class to focus for an entry: the app name, else the desktop-id icon
// (which for most apps is their class, e.g. com.mitchellh.ghostty).
function focusTarget(entry) {
  if (!entry) return ""
  if (isPlainAppName(entry.app)) return String(entry.app)
  if (isPlainAppName(entry.appIcon)) return String(entry.appIcon)
  return ""
}

function isSafeDesktopId(id) {
  var s = String(id || "")
  return /^[A-Za-z0-9][A-Za-z0-9._ -]{0,127}$/.test(s) && s.indexOf("..") < 0
}

function slug(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "")
}

function lastSegment(text) {
  var parts = String(text || "").toLowerCase().split(".")
  for (var i = parts.length - 1; i >= 0; i--) {
    if (parts[i]) return parts[i]
  }
  return ""
}

var GENERIC_SEGMENTS = { desktop: 1, app: 1, application: 1, client: 1, viewer: 1 }

// Match a notification entry to an installed visible desktop entry in strict
// priority order: exact id/startupClass, exact name, then slug/last dotted
// segment (excluding generic segments).
function matchDesktopEntry(entry, desktopEntries) {
  var iconCand = isPlainAppName(entry && entry.appIcon) ? String(entry.appIcon).trim() : ""
  var appCand = isPlainAppName(entry && entry.app) ? String(entry.app).trim() : ""
  if (iconCand === "" && appCand === "") return null

  var raw = desktopEntries || []
  var visible = []
  var i, e
  for (i = 0; i < raw.length; i++) {
    e = raw[i]
    if (!e || e.noDisplay || !isSafeDesktopId(e.id)) continue
    visible.push(e)
  }

  var cands, j, c, cl, cSlug
  // Tier 1: exact id or startupClass
  cands = [iconCand, appCand]
  for (j = 0; j < cands.length; j++) {
    c = cands[j]
    if (c === "") continue
    cl = c.toLowerCase()
    for (i = 0; i < visible.length; i++) {
      e = visible[i]
      if (String(e.id || "").toLowerCase() === cl ||
          String(e.startupClass || "").toLowerCase() === cl) {
        return e
      }
    }
  }

  // Tier 2: exact name
  cands = [appCand, iconCand]
  for (j = 0; j < cands.length; j++) {
    c = cands[j]
    if (c === "") continue
    cl = c.toLowerCase()
    for (i = 0; i < visible.length; i++) {
      e = visible[i]
      if (String(e.name || "").toLowerCase() === cl) return e
    }
  }

  // Tier 3: slug or last dotted segment
  cands = [iconCand, appCand]
  for (j = 0; j < cands.length; j++) {
    c = cands[j]
    if (c === "") continue
    cl = c.toLowerCase()
    cSlug = slug(c)
    if (cSlug.length < 3) continue
    for (i = 0; i < visible.length; i++) {
      e = visible[i]
      if (slug(e.id) === cSlug ||
          slug(e.startupClass) === cSlug ||
          slug(e.name) === cSlug) {
        return e
      }
      if (!GENERIC_SEGMENTS.hasOwnProperty(cl) &&
          (lastSegment(e.id) === cl || lastSegment(e.startupClass) === cl)) {
        return e
      }
    }
  }

  return null
}

// Ordered, case-insensitively deduplicated window class patterns for
// omarchy-hyprland-focus-app.
function focusPatterns(entry, desktopEntry) {
  var raw = [
    desktopEntry && desktopEntry.startupClass,
    focusTarget(entry),
    desktopEntry && desktopEntry.id
  ]
  var out = []
  var seen = {}
  for (var i = 0; i < raw.length; i++) {
    var val = raw[i] ? String(raw[i]).trim() : ""
    if (!isPlainAppName(val)) continue
    var key = val.toLowerCase()
    if (seen.hasOwnProperty(key)) continue
    seen[key] = true
    out.push(val)
  }
  return out
}

// Unread count: entries newer than lastSeen (newest first, so stop early).
function unreadCount(entries, lastSeen) {
  var n = 0
  for (var i = 0; i < (entries || []).length; i++) {
    if (Number(entries[i].timestamp) > lastSeen) n++
    else break
  }
  return n
}

if (typeof module !== "undefined") {
  module.exports = {
    plain: plain,
    sender: sender,
    matches: matches,
    filter: filter,
    groupOf: groupOf,
    groupByApp: groupByApp,
    groupGlyph: groupGlyph,
    stack: stack,
    dayOf: dayOf,
    relativeTime: relativeTime,
    wrapIndex: wrapIndex,
    clampIndex: clampIndex,
    isSafeImagePath: isSafeImagePath,
    isPlainAppName: isPlainAppName,
    focusTarget: focusTarget,
    isSafeDesktopId: isSafeDesktopId,
    matchDesktopEntry: matchDesktopEntry,
    focusPatterns: focusPatterns,
    unreadCount: unreadCount
  }
}
