// Draws the contribution graph as the Isometric Contributions extension does
// (https://github.com/jasonlong/isometric-contributions, MIT, © Jason Long):
// same projection, bar heights and streak rules. The only input is the
// logged-out contributions page, so the image shows nothing a visitor can't see.

type Day = { date: string; week: number; level: number; count: number };

async function fetchDays(user: string, year?: number): Promise<Day[]> {
  const range = year ? `?from=${year}-01-01&to=${year}-12-31` : "";
  const res = await fetch(`https://github.com/users/${user}/contributions${range}`);
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for the contributions page`);
  const html = await res.text();

  const counts = new Map<string, number>();
  for (const [, id, text] of html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)</g)) {
    const found = text.match(/([\d,]+|No)\+? contributions? on/);
    if (found) counts.set(id, found[1] === "No" ? 0 : Number(found[1].replaceAll(",", "")));
  }

  // Throwing on anything unexpected keeps the last good image published.
  const days = [...html.matchAll(/<td\b[^>]*\bdata-date="[^>]*>/g)].map(([tag]) => {
    const attr = (name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
    const count = counts.get(attr("id") ?? "");
    if (count === undefined) throw new Error("Day without a count: GitHub's markup changed");
    return { date: attr("data-date")!, week: Number(attr("data-ix")), level: Number(attr("data-level")), count };
  });
  if (!days.length) throw new Error("No calendar days found: GitHub's markup changed");
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

// A streak running into the start of the visible year can reach further back.
async function withHistory(user: string, days: Day[]): Promise<Day[]> {
  let all = days;
  for (let year = Number(days[0].date.slice(0, 4)); all[0].count > 0 && year >= 2008; year--) {
    const earlier = (await fetchDays(user, year)).filter((d) => d.date < all[0].date);
    if (!earlier.length) continue; // the range already starts on January 1
    const gap = earlier.findLastIndex((d) => d.count === 0);
    all = [...earlier.slice(gap + 1), ...all];
    if (gap !== -1) break;
  }
  return all;
}

type Streak = { length: number; from: string; to: string };

function streaks(days: Day[]): { longest: Streak; current: Streak } {
  let longest: Streak = { length: 0, from: "", to: "" };
  let run = 0;
  let start = "";
  for (const day of days) {
    if (!day.count) { run = 0; continue; }
    if (!run) start = day.date;
    if (++run >= longest.length) longest = { length: run, from: start, to: day.date };
  }

  let end = days.length - 1;
  if (!days[end].count) end--; // a quiet today hasn't broken the streak yet
  let before = end;
  while (before >= 0 && days[before].count) before--;
  const current = end > before
    ? { length: end - before, from: days[before + 1].date, to: days[end].date }
    : { length: 0, from: "", to: "" };
  return { longest, current };
}

const dates = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...options });
const short = dates({});
const full = dates({ year: "numeric" });
const between = (from: string, to: string, format = short) => format.formatRange(new Date(from), new Date(to));

const themes = {
  dark: { text: "#e6edf3", muted: "#9198a1", line: "#3d444d", value: "#56d364", levels: ["#21262d", "#033a16", "#196c2e", "#2ea043", "#56d364"] },
  light: { text: "#1f2328", muted: "#59636e", line: "#d1d9e0", value: "#1a7f37", levels: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"] },
};
type Theme = (typeof themes)["dark"];

const darken = (hex: string, by: number) =>
  "#" + [1, 3, 5].map((i) => Math.max(0, parseInt(hex.slice(i, i + 2), 16) - by).toString(16).padStart(2, "0")).join("");

const WIDTH = 900;
const PAD = 16;

const text = (x: number, y: number, body: string, fill: string, size = 13, extra = "") =>
  `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" ${extra}>${body}</text>`;

function bars(days: Day[], theme: Theme, top: number): { svg: string; bottom: number } {
  const weeks = 1 + Math.max(...days.map((d) => d.week));
  const max = Math.max(...days.map((d) => d.count)) || 1;
  const hw = (WIDTH - 4 * PAD) / (weeks + 7); // half the width of one tile
  const hh = hw / 2;
  const scale = hw / 15;

  const tiles = days.map((day) => {
    const weekday = new Date(day.date).getUTCDay();
    return {
      ...day,
      x: (WIDTH - (weeks + 7) * hw) / 2 + 7 * hw + (day.week - weekday) * hw,
      y: (day.week + weekday) * hh,
      h: (3 + Math.floor((100 * day.count) / max)) * scale,
      depth: day.week + weekday,
    };
  });
  const shift = top - Math.min(...tiles.map((t) => t.y - hh - t.h));
  const bottom = shift + Math.max(...tiles.map((t) => t.y + hh));

  const svg = tiles
    .sort((a, b) => a.depth - b.depth)
    .map((t) => {
      const { x } = t;
      const y = t.y + shift;
      const color = theme.levels[t.level];
      const faces = (h: number) => [
        [[x, y - h - hh], [x + hw, y - h], [x, y - h + hh], [x - hw, y - h]],
        [[x - hw, y - h], [x, y - h + hh], [x, y + hh], [x - hw, y]],
        [[x, y - h + hh], [x + hw, y - h], [x + hw, y], [x, y + hh]],
      ].map((face) => face.map(([px, py]) => `${+px.toFixed(1)},${+py.toFixed(1)}`).join(" "));
      const floor = 3 * scale;
      const flat = faces(floor);
      const delay = t.week * 0.012;
      const duration = delay + 0.65;
      return faces(t.h)
        .map((points, i) => {
          const fill = [color, darken(color, 40), darken(color, 20)][i];
          if (t.h <= floor) return `<polygon points="${points}" fill="${fill}"/>`;
          return (
            `<polygon points="${points}" fill="${fill}"><animate attributeName="points" dur="${duration.toFixed(2)}s" ` +
            `values="${flat[i]};${flat[i]};${points}" keyTimes="0;${(delay / duration).toFixed(3)};1" ` +
            `calcMode="spline" keySplines="0 0 1 1;.3 0 .2 1"/></polygon>`
          );
        })
        .join("");
    })
    .join("\n");
  return { svg, bottom };
}

type Column = { label: string; value: string; unit?: string; notes: string[] };

function card(x: number, y: number, width: number, title: string, icon: string, columns: Column[], theme: Theme, aside = "") {
  const inner = (width - 32) / columns.length;
  return [
    `<rect x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="147" rx="6" fill="none" stroke="${theme.line}"/>`,
    `<g transform="translate(${x + 16} ${y + 16})" fill="none" stroke="${theme.value}" stroke-width="1.4" stroke-linejoin="round"><path d="${icon}"/></g>`,
    text(x + 38, y + 29, title, theme.text, 15, `font-weight="600"`),
    aside && text(x + width - 16, y + 29, aside, theme.muted, 12, `text-anchor="end"`),
    ...columns.map((column, i) => {
      const left = x + 16 + i * inner + (i ? 16 : 0);
      const unit = column.unit ? `<tspan font-size="13" font-weight="500"> ${column.unit}</tspan>` : "";
      return [
        i ? `<path d="M${x + 16 + i * inner} ${y + 48}v84" stroke="${theme.line}"/>` : "",
        text(left, y + 61, column.label, theme.text, 13, `font-weight="600"`),
        text(left, y + 92, column.value + unit, theme.value, 26, `font-weight="600"`),
        ...column.notes.map((note, line) => text(left, y + 112 + line * 17, note, theme.muted, 12)),
      ].join("");
    }),
  ].join("\n");
}

const CUBE = "M8 1 14.25 4.5V11.5L8 15 1.75 11.5V4.5L8 1ZM2 4.65 8 8 14 4.65M8 8V15";
const FLAME =
  "M8 15a5.5 5.5 0 0 1-5.5-5.5c0-1.4.5-2.6 1.4-3.8.1 1.5.8 2.4 1.7 2.9C5 5.5 8.6 4 8 1c3 1.9 5.5 5.1 5.5 8.5A5.5 5.5 0 0 1 8 15ZM6 13c0-1.2 1.3-2 2.2-3.5C9.4 10.7 10 12 10 13a2 2 0 1 1-4 0Z";

export async function build(user: string): Promise<Record<string, string>> {
  const days = await fetchDays(user);
  const { longest, current } = streaks(await withHistory(user, days));

  const total = days.reduce((sum, d) => sum + d.count, 0);
  const thisWeek = days.filter((d) => d.week === days.at(-1)!.week);
  const best = days.reduce((a, b) => (b.count > a.count ? b : a));
  const count = (n: number) => n.toLocaleString("en-US");

  // A long range doesn't fit its column on one line, so it wraps after the dash.
  const streak = (label: string, s: Streak): Column => {
    const range = !s.length ? [`No ${label.toLowerCase()} streak`]
      : s.length > 365 ? [`${full.format(new Date(s.from))} –`, full.format(new Date(s.to))]
      : [between(s.from, s.to)];
    return { label, value: count(s.length), unit: s.length === 1 ? "day" : "days", notes: range };
  };

  return Object.fromEntries(
    Object.entries(themes).map(([name, theme]) => {
      const graph = bars(days, theme, 56);
      const cards = graph.bottom + 24;
      const height = Math.ceil(cards + 148 + PAD);
      const left = 500;
      const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" ` +
          `font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">`,
        `<rect x=".5" y=".5" width="${WIDTH - 1}" height="${height - 1}" rx="8" fill="none" stroke="${theme.line}"/>`,
        `<rect x="${PAD + 4}" y="23" width="12" height="12" rx="3" fill="${theme.value}"/>`,
        text(PAD + 24, 34, `<tspan font-weight="600">${count(total)} contributions</tspan><tspan fill="${theme.muted}"> in the last year</tspan>`, theme.text, 16),
        graph.svg,
        card(PAD, cards, left, "Contributions", CUBE, [
          { label: "Total", value: count(total), notes: [`${+(total / days.length).toFixed(2)} per day`] },
          { label: "This week", value: count(thisWeek.reduce((sum, d) => sum + d.count, 0)), notes: [between(thisWeek[0].date, days.at(-1)!.date)] },
          { label: "Best day", value: count(best.count), notes: [best.count ? short.format(new Date(best.date)) : "No activity"] },
        ], theme, between(days[0].date, days.at(-1)!.date, full)),
        card(PAD + left + 12, cards, WIDTH - 2 * PAD - left - 12, "Streaks", FLAME, [
          streak("Longest", longest),
          streak("Current", current),
        ], theme),
        `</svg>`,
      ].join("\n");
      return [`contributions-${name}.svg`, svg];
    }),
  );
}
