import { subscribe, money } from "../helpers.js";

const MONTHS_SHOWN  = 12
const MONTH_NAMES   = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", 
                    "Aug", "Sep", "Oct", "Nov", "Dec"];
const PADDING       = { top: 12, right: 8, bottom:40, left:46};
const MAX_BAR_WIDTH = 44;
const TARGET_TICKS  = 4;

//builds the last n calendar months (oldest to newest), eacht with an empty total
function buildMonths(count) {
    const now = new Date();
    return Array.from({ length: count }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        return { key, year: d.getFullYear(), month: d.getMonth(), total: 0, count: 0};
    });
}

function sumByMonth(expenses, category) {
    const months    = buildMonths(MONTHS_SHOWN);
    const byKey     = new Map(months.map((m) => [m.key, m]));

    expenses.forEach((e) => {
        if(!e.date || (category !== "all" && e.category !== category)) return;

        const bucket = byKey.get(e.date.slice(0, 7));

        if(!bucket) return;

        bucket.total += Number(e.amount || 0);
        bucket.count++;
    });
    return months;
}

//Picks a round step size for the y-axis based on the max value and target number of ticks
function roundStep(max) {
    const rawNum    = max / TARGET_TICKS;
    const pow       = 10 ** Math.floor(Math.log10(rawNum));
    const fraction  = rawNum / pow;
    const step      = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ?5 : 10) * pow;
    return { step, top: step * Math.ceil(max / step) };
}

const compact = (n) => (n >= 1000 ? `$${+(n / 1000).toFixed(1)}k` : `$${+n.toFixed(2)}`);

//Rectangle with rounded top corners only, to the bars sit flat on axies
function barPath(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height);
    return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
}

function renderChart(host, months) {
    const width = host.clientWidth;
    const height = host.clientHeight;

    if(!width || !height) return;
    
    const max = Math.max(...months.map((m) => m.total));
    if (max <= 0) {
        host.innerHTML = '<p class="mc-empty">No expenses to chart yet!</p>';
        return;
    }


    const { step, top } = roundStep(max);
    const plotWidth  = width - PADDING.left - PADDING.right;
    const plotHeight = height - PADDING.top - PADDING.bottom;
    const slot       = plotWidth / months.length;
    const barWidth   = Math.min(slot * 0.62, MAX_BAR_WIDTH);
    const yFormat    = (value) => PADDING.top + plotHeight * (1 - value / top);
    const currentKey = months[months.length - 1].key;

    let grid = "";
    for (let v = 0; v <= top + step / 2; v += step) {
        const y = yFormat(v);
        grid    += `<line class="mc-grid" x1="${PADDING.left}" x2="${width - PADDING.right}" y1="${y}" y2="${y}"/>`;
        grid    += `<text class="mc-axis" x="${PADDING.left - 8}" y="${y + 4}" text-anchor="end">${compact(v)}</text>`;
    }

    const columns = months.map((m, i) => {
        const colX = PADDING.left + slot * i;
        const cx = colX + slot / 2;
        const barH = (m.total / top) * plotHeight;
        const bar = m.total > 0
        ? `<path class="mc-bar${m.key === currentKey ? " is-current" : ""}" d="${barPath(cx - barWidth / 2, PADDING.top + plotHeight - barH, barWidth, barH, 3)}"/>`
        : "";
        
        const showYear = m.month === 0 || i === 0;
        return `<g class="mc-col" data-i="${i}">
        <rect class="mc-hit" x="${colX}" y="${PADDING.top}" width="${slot}" height="${plotHeight}"/>
        ${bar}
        <text class="mc-axis" x="${cx}" y="${PADDING.top + plotHeight + 18}" text-anchor="middle">${MONTH_NAMES[m.month]}</text>
        ${showYear ? `<text class="mc-axis mc-year" x="${cx}" y="${PADDING.top + plotHeight + 32}" text-anchor="middle">${m.year}</text>` : ""}
        </g>`;
    }).join("");

    const summary = months.map((m) => `${MONTH_NAMES[m.month]} ${m.year}: ${money(m.total)}`).join(", ");

    host.innerHTML = `
        <svg width="${width}" height="${height}" role="img" aria-label="Money spent per month. ${summary}">
        ${grid}
        <line class="mc-baseline" x1="${PADDING.left}" x2="${width - PADDING.right}" y1="${yFormat(0)}" y2="${yFormat(0)}"/>
        ${columns}
        </svg>
        <div class="mc-tip" hidden></div>`;
}
    
export function initMonthlyChart() {
    const card = document.querySelector(".trend");
    const host = card.querySelector(".monthly-chart");
    const scope  = card.querySelector(".chart-scope");
    let months = buildMonths(MONTHS_SHOWN);

    const draw = () => renderChart(host, months);

    subscribe(({ expenses, category }) => {
        months = sumByMonth(expenses, category);
        scope.textContent = `Last ${MONTHS_SHOWN} months` + (category === "all" ? "" : ` · ${category}`);
        draw();
    });

    new ResizeObserver(draw).observe(host);

    const showTip = (col) => {
        const tip = host.querySelector(".mc-tip");
        if(!tip) return;

        const i          = Number(col.dataset.i);
        const m          = months[i];
        const slot       = (host.clientWidth - PADDING.left - PADDING.right) / months.length;
        const plotHeight = host.clientHeight - PADDING.top - PADDING.bottom;
        const max        = Math.max(...months.map((x) => x.total));
        const { top }    = roundStep(max);

        tip. innerHTML = `<strong>${MONTH_NAMES[m.month]} ${m.year}</strong><span>${money(m.total)} · ${m.count === 1 ? "1 expense" : `${m.count} expenses`}</span>`;
        tip.hidden     = false;

        const half = tip.offsetWidth / 2;
        const x = Math.min(Math.max(PADDING.left + slot * (i +0.5), half),host.clientWidth - half);
        const y = PADDING.top + plotHeight * (1 - m.total / top);
        tip.style.left = `${x}px`;
        tip.style.top  = `${Math.max(y - 8, tip.offsetHeight + 4)}px`;
        
    };

    host.addEventListener("mouseover", (e) => {
        const column = e.target.closest(".mc-col");
        if(column) showTip(column);
    });

    host.addEventListener("mouseleave", () => {
        const tip = host.querySelector(".mc-tip");
        if(tip) tip.hidden = true;
    });
    
}
