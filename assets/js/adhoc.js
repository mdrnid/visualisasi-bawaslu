/** Modul Pengawas Adhoc 2024 (Admin Lokal): Pemilih Event & Sheet, Grafik, Pagination Server-Side, CRUD & Ekspor. */
import * as C from './charts.js';
import * as UI from './ui.js';
import { esc, safeHref } from './text-utils.js';

const { $, $$ } = UI;

export const ADHOC_EVENTS = {
    PEMILU_2024: {
        label: 'Pemilu 2024',
        shortLabel: 'Pemilu',
        badgeClass: 'adhoc-badge--pemilu',
        sheets: [
            { value: 'KECAMATAN', label: 'Kecamatan', fullLabel: 'Sheet: Kecamatan' },
            { value: 'KELURAHANDESA', label: 'Kelurahan / Desa', fullLabel: 'Sheet: Kelurahan / Desa' },
        ],
    },
    PEMILIHAN_2024: {
        label: 'Pemilihan 2024',
        shortLabel: 'Pemilihan',
        badgeClass: 'adhoc-badge--pemilihan',
        sheets: [
            { value: 'PANWASCAM', label: 'PANWASCAM', fullLabel: 'Sheet: PANWASCAM' },
            { value: 'PKD', label: 'PKD', fullLabel: 'Sheet: PKD' },
            { value: 'PTPS', label: 'PTPS', fullLabel: 'Sheet: PTPS' },
        ],
    },
};

const SHEET_LABEL_MAP = {
    KECAMATAN: 'Kecamatan',
    KELURAHANDESA: 'Kelurahan / Desa',
    PANWASCAM: 'PANWASCAM',
    PKD: 'PKD',
    PTPS: 'PTPS',
};

const adhocState = {
    bound: false,
    loadedOnce: false,
    election_type: '',
    sheet_group: '',
    district: '',
    subdistrict: '',
    q: '',
    page: 0,
    pageSize: 50,
    sortKey: 'district',
    sortDir: 'asc',
    items: [],
    total: 0,
    summary: null,
    reqSeq: 0,
    loading: false,
};

function fmtNum(n) {
    return Number(n || 0).toLocaleString('id-ID');
}

function eventLabel(type) {
    return ADHOC_EVENTS[type]?.label || type || '—';
}

function sheetLabel(group) {
    return SHEET_LABEL_MAP[group] || group || '—';
}

function genderLabel(code) {
    if (code === 'L') return 'Laki-laki';
    if (code === 'P') return 'Perempuan';
    return '';
}

function debounce(fn, ms = 260) {
    let t;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...args), ms);
    };
}

function buildFilterParams({ includePaging = false } = {}) {
    const p = new URLSearchParams();
    if (adhocState.election_type) p.set('election_type', adhocState.election_type);
    if (adhocState.sheet_group) p.set('sheet_group', adhocState.sheet_group);
    if (adhocState.district) p.set('district', adhocState.district);
    if (adhocState.subdistrict) p.set('subdistrict', adhocState.subdistrict);
    if (adhocState.q.trim()) p.set('q', adhocState.q.trim());
    if (includePaging) {
        p.set('page', String(adhocState.page));
        p.set('pageSize', String(adhocState.pageSize));
        p.set('sortKey', adhocState.sortKey);
        p.set('sortDir', adhocState.sortDir);
    }
    return p;
}

async function fetchJson(url, options = {}) {
    const res = await fetch(url, { cache: 'no-store', ...options });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
}

function updateBadge(totalAll) {
    const badge = $('#adhocBadge');
    if (!badge) return;
    const count = Number(totalAll || 0);
    badge.textContent = fmtNum(count);
    badge.hidden = count <= 0;
}

export async function refreshAdhocBadge() {
    try {
        const { ok, data } = await fetchJson('/api/adhoc/summary');
        if (ok && data?.summary) {
            updateBadge(data.summary.total_all);
        }
    } catch (err) {
        console.warn('[adhoc] Gagal memuat badge awal:', err.message);
    }
}

/* ---------- Selector Event & Sheet Cards ---------- */

function renderGroupCards(summary) {
    const byGroup = new Map();
    for (const row of summary?.by_group || []) {
        byGroup.set(`${row.election_type}|${row.sheet_group}`, Number(row.count || 0));
    }

    const pemiluKec = byGroup.get('PEMILU_2024|KECAMATAN') || 0;
    const pemiluDesa = byGroup.get('PEMILU_2024|KELURAHANDESA') || 0;
    const pemiluTotal = pemiluKec + pemiluDesa;

    const pemilihanPanwas = byGroup.get('PEMILIHAN_2024|PANWASCAM') || 0;
    const pemilihanPkd = byGroup.get('PEMILIHAN_2024|PKD') || 0;
    const pemilihanPtps = byGroup.get('PEMILIHAN_2024|PTPS') || 0;
    const pemilihanTotal = pemilihanPanwas + pemilihanPkd + pemilihanPtps;

    const activeAllTotal = pemiluTotal + pemilihanTotal;

    const setText = (id, val) => {
        const el = $(id);
        if (el) el.textContent = fmtNum(val);
    };

    setText('#adhocCountAll', activeAllTotal);
    setText('#adhocCountPemilu', pemiluTotal);
    setText('#adhocCountPemiluKec', pemiluKec);
    setText('#adhocCountPemiluDesa', pemiluDesa);
    setText('#adhocCountPemilihan', pemilihanTotal);
    setText('#adhocCountPemilihanPanwas', pemilihanPanwas);
    setText('#adhocCountPemilihanPkd', pemilihanPkd);
    setText('#adhocCountPemilihanPtps', pemilihanPtps);

    updateBadge(summary?.total_all);

    // Highlight active states
    const activeKey = `${adhocState.election_type}|${adhocState.sheet_group}`;
    const btnAll = $('#btnAdhocAll');
    if (btnAll) {
        const isAll = !adhocState.election_type && !adhocState.sheet_group;
        btnAll.classList.toggle('btn--primary', isAll);
        btnAll.classList.toggle('btn--ghost', !isAll);
    }

    $$('[data-event-card]').forEach((card) => {
        card.classList.toggle('is-active', card.dataset.eventCard === adhocState.election_type);
    });

    $$('[data-adhoc-select]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.adhocSelect === activeKey);
    });

    // Update label kelompok aktif di header tabel
    const labelEl = $('#adhocActiveGroupLabel');
    if (labelEl) {
        const parts = [];
        if (adhocState.election_type) {
            parts.push(eventLabel(adhocState.election_type));
            if (adhocState.sheet_group) {
                parts.push('Sheet: ' + sheetLabel(adhocState.sheet_group));
            } else {
                const countSheets = ADHOC_EVENTS[adhocState.election_type]?.sheets?.length || 0;
                parts.push(`Semua ${countSheets} Sheet`);
            }
        } else {
            parts.push('Semua Event & 5 Sheet');
        }
        if (adhocState.district) parts.push(adhocState.district);
        if (adhocState.subdistrict) parts.push('Kec. ' + adhocState.subdistrict);
        labelEl.textContent = parts.join(' · ');
    }
}

/* ---------- Cascading Filter Wilayah ---------- */

function renderWilayahFilters(summary) {
    const distSel = $('#adhocDistrict');
    const subSel = $('#adhocSubdistrict');

    if (distSel) {
        const districts = Array.isArray(summary?.districts) ? [...summary.districts] : [];
        if (adhocState.district && !districts.includes(adhocState.district)) {
            districts.unshift(adhocState.district);
        }
        distSel.innerHTML =
            '<option value="">Semua Kab/Kota</option>' +
            districts
                .map(
                    (d) =>
                        `<option value="${esc(d)}"${d === adhocState.district ? ' selected' : ''}>${esc(d)}</option>`
                )
                .join('');
    }

    if (subSel) {
        if (!adhocState.district) {
            subSel.disabled = true;
            subSel.innerHTML = '<option value="">Pilih Kab/Kota dahulu</option>';
        } else {
            const subs = Array.isArray(summary?.subdistricts) ? summary.subdistricts : [];
            const names = subs.map((s) => s.subdistrict);
            const extraOpt =
                adhocState.subdistrict && !names.includes(adhocState.subdistrict)
                    ? `<option value="${esc(adhocState.subdistrict)}" selected>${esc(adhocState.subdistrict)}</option>`
                    : '';
            subSel.disabled = false;
            subSel.innerHTML =
                '<option value="">Semua Kecamatan</option>' +
                extraOpt +
                subs
                    .map(
                        (s) =>
                            `<option value="${esc(s.subdistrict)}"${
                                s.subdistrict === adhocState.subdistrict ? ' selected' : ''
                            }>${esc(s.subdistrict)} (${fmtNum(s.count)})</option>`
                    )
                    .join('');
        }
    }
}

/* ---------- Grafik Ringkasan Adhoc ---------- */

async function renderAdhocCharts(summary) {
    if (!summary) return;
    try {
        await C.ensureChartLib();
    } catch (err) {
        console.warn('[adhoc] Chart.js tidak tersedia:', err.message);
        return;
    }
    C.applyDefaults();

    // Chart 1: Kab/Kota atau Kecamatan jika 1 Kab/Kota dipilih
    const distTitle = $('#adhocChartDistrictTitle');
    const distHint = $('#adhocHintDistrict');
    const barColor = adhocState.election_type === 'PEMILU_2024' ? '#2563EB' : C.PALETTE[0];

    if (adhocState.district && Array.isArray(summary.subdistricts) && summary.subdistricts.length > 0) {
        const sortedSubs = [...summary.subdistricts].sort((a, b) => b.count - a.count);
        const topSubs = sortedSubs.slice(0, 20);
        if (distTitle) distTitle.textContent = `Sebaran per Kecamatan — ${adhocState.district}`;
        if (distHint) {
            distHint.textContent =
                sortedSubs.length > 20
                    ? `Top 20 dari ${sortedSubs.length} kecamatan`
                    : `${sortedSubs.length} kecamatan`;
        }
        C.barChart(
            'chAdhocDistrict',
            {
                labels: topSubs.map((s) => s.subdistrict),
                values: topSubs.map((s) => s.count),
            },
            { horizontal: true, color: barColor, suffix: ' orang' }
        );
    } else {
        const rows = Array.isArray(summary.by_district) ? summary.by_district : [];
        if (distTitle) {
            distTitle.textContent = adhocState.sheet_group
                ? `Sebaran ${eventLabel(adhocState.election_type)} (${sheetLabel(adhocState.sheet_group)}) per Kab/Kota`
                : adhocState.election_type
                  ? `Sebaran ${eventLabel(adhocState.election_type)} per Kabupaten / Kota`
                  : 'Sebaran Pengawas Adhoc per Kabupaten / Kota';
        }
        if (distHint) distHint.textContent = `${rows.length} kab/kota`;
        C.barChart(
            'chAdhocDistrict',
            {
                labels: rows.map((r) => r.district),
                values: rows.map((r) => r.count),
            },
            { horizontal: rows.length > 8, color: barColor, suffix: ' orang' }
        );
    }

    // Chart 2: Proporsi Kelompok Sheet atau Komposisi Gender
    const grpTitle = $('#adhocChartGroupTitle');
    const grpHint = $('#adhocHintGroup');

    const genderRows = Array.isArray(summary.by_gender) ? summary.by_gender : [];
    const knownGenderCount = genderRows
        .filter((g) => g.gender === 'L' || g.gender === 'P')
        .reduce((acc, g) => acc + Number(g.count || 0), 0);

    if (adhocState.sheet_group && knownGenderCount > 0) {
        if (grpTitle) grpTitle.textContent = `Komposisi Gender — ${sheetLabel(adhocState.sheet_group)}`;
        if (grpHint) grpHint.textContent = `${fmtNum(summary.total)} orang`;
        const labels = [];
        const values = [];
        for (const g of genderRows) {
            labels.push(g.gender === 'L' ? 'Laki-laki' : g.gender === 'P' ? 'Perempuan' : 'Belum tercatat');
            values.push(g.count);
        }
        C.donutChart('chAdhocGroup', { labels, values });
        return;
    }

    const byGroup = new Map();
    for (const row of summary.by_group || []) {
        byGroup.set(`${row.election_type}|${row.sheet_group}`, Number(row.count || 0));
    }

    if (adhocState.election_type === 'PEMILU_2024') {
        if (grpTitle) grpTitle.textContent = 'Proporsi Sheet Pemilu 2024';
        if (grpHint) grpHint.textContent = '2 sheet';
        C.donutChart('chAdhocGroup', {
            labels: ['Sheet: Kecamatan', 'Sheet: Kelurahan / Desa'],
            values: [
                byGroup.get('PEMILU_2024|KECAMATAN') || 0,
                byGroup.get('PEMILU_2024|KELURAHANDESA') || 0,
            ],
        });
    } else if (adhocState.election_type === 'PEMILIHAN_2024') {
        if (grpTitle) grpTitle.textContent = 'Proporsi Sheet Pemilihan 2024';
        if (grpHint) grpHint.textContent = '3 sheet';
        C.donutChart('chAdhocGroup', {
            labels: ['Sheet: PANWASCAM', 'Sheet: PKD', 'Sheet: PTPS'],
            values: [
                byGroup.get('PEMILIHAN_2024|PANWASCAM') || 0,
                byGroup.get('PEMILIHAN_2024|PKD') || 0,
                byGroup.get('PEMILIHAN_2024|PTPS') || 0,
            ],
        });
    } else {
        if (grpTitle) grpTitle.textContent = 'Proporsi 5 Kelompok Sheet';
        if (grpHint) grpHint.textContent = 'Pemilu (2) & Pemilihan (3)';
        C.donutChart('chAdhocGroup', {
            labels: [
                'Pemilu · Kecamatan',
                'Pemilu · Kel/Desa',
                'Pemilihan · PANWASCAM',
                'Pemilihan · PKD',
                'Pemilihan · PTPS',
            ],
            values: [
                byGroup.get('PEMILU_2024|KECAMATAN') || 0,
                byGroup.get('PEMILU_2024|KELURAHANDESA') || 0,
                byGroup.get('PEMILIHAN_2024|PANWASCAM') || 0,
                byGroup.get('PEMILIHAN_2024|PKD') || 0,
                byGroup.get('PEMILIHAN_2024|PTPS') || 0,
            ],
        });
    }
}

/* ---------- Tabel Server-Side Paginated ---------- */

function activeColumns() {
    const showTps =
        !adhocState.sheet_group ||
        adhocState.sheet_group === 'PTPS' ||
        adhocState.election_type === 'PEMILIHAN_2024';
    const showVillage =
        adhocState.sheet_group !== 'KECAMATAN' && adhocState.sheet_group !== 'PANWASCAM';
    const showGender = adhocState.election_type !== 'PEMILIHAN_2024';

    const cols = [
        { key: 'sheet_group', label: 'Event / Sheet', sortable: true },
        { key: 'district', label: 'Kab / Kota', sortable: true },
        { key: 'subdistrict', label: 'Kecamatan', sortable: true },
    ];
    if (showVillage) cols.push({ key: 'village', label: 'Desa / Kelurahan', sortable: true });
    if (showTps) cols.push({ key: 'tps_number', label: 'TPS', sortable: true });
    cols.push({ key: 'name', label: 'Nama Lengkap', sortable: true });
    if (showGender) cols.push({ key: 'gender', label: 'JK', sortable: true });
    cols.push({ key: 'phone', label: 'Kontak (Internal)', sortable: false });
    cols.push({ key: '_actions', label: 'Aksi', sortable: false });
    return cols;
}

function renderAdhocTable() {
    const thead = $('#adhocGrid thead');
    const tbody = $('#adhocGrid tbody');
    if (!thead || !tbody) return;

    const cols = activeColumns();
    thead.innerHTML =
        '<tr>' +
        '<th style="width:54px; text-align:center;">No.</th>' +
        cols
            .map((c) => {
                if (c.key === '_actions') {
                    return `<th class="adhoc-col-actions">${esc(c.label)}</th>`;
                }
                if (!c.sortable) return `<th>${esc(c.label)}</th>`;
                const isSorted = adhocState.sortKey === c.key;
                const arrow = isSorted ? (adhocState.sortDir === 'asc' ? ' ↑' : ' ↓') : '';
                return `<th data-adhoc-sort="${esc(c.key)}" class="${isSorted ? 'th-sorted' : ''}" style="cursor:pointer;">${esc(c.label)}${arrow ? `<span class="sort-icon">${arrow}</span>` : ''}</th>`;
            })
            .join('') +
        '</tr>';

    const start = adhocState.page * adhocState.pageSize;

    if (adhocState.loading) {
        tbody.innerHTML = `<tr><td class="empty" colspan="${cols.length + 1}">Memuat data Pengawas Adhoc…</td></tr>`;
    } else if (!adhocState.items.length) {
        tbody.innerHTML = `<tr><td class="empty" colspan="${cols.length + 1}">Tidak ada data Pengawas Adhoc yang cocok dengan filter saat ini.</td></tr>`;
    } else {
        tbody.innerHTML = adhocState.items
            .map((row, idx) => {
                const evMeta = ADHOC_EVENTS[row.election_type] || { shortLabel: row.election_type, badgeClass: '' };
                const cells = cols.map((c) => {
                    if (c.key === 'sheet_group') {
                        return `<td><div style="display:flex; flex-direction:column; gap:3px; align-items:flex-start;">
                            <span class="adhoc-badge ${esc(evMeta.badgeClass)}">${esc(evMeta.shortLabel)}</span>
                            <span class="adhoc-sheet-tag">${esc(sheetLabel(row.sheet_group))}</span>
                        </div></td>`;
                    }
                    if (c.key === 'gender') {
                        const g = genderLabel(row.gender);
                        if (!g) return '<td><span class="na-cell">—</span></td>';
                        const cls = row.gender === 'L' ? 'badge-gender--male' : 'badge-gender--female';
                        return `<td><span class="badge-gender ${cls}">${esc(g)}</span></td>`;
                    }
                    if (c.key === 'tps_number') {
                        return row.tps_number
                            ? `<td class="font-mono" style="text-align:center;">${esc(row.tps_number)}</td>`
                            : '<td style="text-align:center;"><span class="na-cell">—</span></td>';
                    }
                    if (c.key === 'name') {
                        const sub = row.nik ? `<div class="muted" style="font-size:11px;">NIK: ${esc(row.nik)}</div>` : '';
                        return `<td class="adhoc-col-wrap"><strong>${esc(row.name || '—')}</strong>${sub}</td>`;
                    }
                    if (c.key === 'phone') {
                        const parts = [];
                        if (row.phone) {
                            parts.push(
                                `<a class="wa-chip" href="${safeHref(UI.waLink(row.phone))}" target="_blank" rel="noopener">+${esc(row.phone)}</a>`
                            );
                        }
                        if (row.email) {
                            parts.push(
                                `<div style="margin-top:3px;"><a class="email-link" href="${safeHref('mailto:' + row.email)}" style="font-size:11.5px;">${esc(row.email)}</a></div>`
                            );
                        }
                        return `<td>${parts.length ? parts.join('') : '<span class="na-cell">—</span>'}</td>`;
                    }
                    if (c.key === '_actions') {
                        return `<td class="adhoc-col-actions">
                            <div class="adhoc-actions">
                                <button type="button" class="btn btn--ghost adhoc-action-btn" data-adhoc-edit="${esc(row.id)}">Edit</button>
                                <button type="button" class="btn btn--danger adhoc-action-btn" data-adhoc-delete="${esc(row.id)}">Hapus</button>
                            </div>
                        </td>`;
                    }
                    const val = row[c.key];
                    const wrapCls = c.key === 'subdistrict' || c.key === 'village' ? ' class="adhoc-col-wrap"' : '';
                    return `<td${wrapCls}>${val ? esc(val) : '<span class="na-cell">—</span>'}</td>`;
                });

                return `<tr data-adhoc-id="${esc(row.id)}" tabindex="0" style="cursor:pointer;">
                    <td style="text-align:center; color:#999;">${fmtNum(start + idx + 1)}</td>
                    ${cells.join('')}
                </tr>`;
            })
            .join('');
    }

    const total = adhocState.total;
    const from = total > 0 ? start + 1 : 0;
    const to = Math.min(start + adhocState.items.length, total);

    const countEl = $('#adhocTableCount');
    if (countEl) countEl.textContent = `(${fmtNum(total)} baris)`;

    const pagerInfo = $('#adhocPagerInfo');
    if (pagerInfo) {
        pagerInfo.textContent = `Menampilkan ${fmtNum(from)}–${fmtNum(to)} dari ${fmtNum(total)} pengawas`;
    }

    const prevBtn = $('#adhocPrevPage');
    if (prevBtn) prevBtn.disabled = adhocState.page <= 0 || adhocState.loading;
    const nextBtn = $('#adhocNextPage');
    if (nextBtn) nextBtn.disabled = to >= total || adhocState.loading;
}

/* ---------- Drawer Detail Adhoc (Internal + PII) ---------- */

function openAdhocDrawer(rec) {
    const drawer = $('#drawer');
    if (!drawer || !rec) return;

    const titleEl = $('#drawerTitle');
    if (titleEl) titleEl.textContent = rec.name || '(Tanpa nama)';

    const evMeta = ADHOC_EVENTS[rec.election_type] || { label: rec.election_type, badgeClass: '' };
    const dlRows = [
        ['Event / Sumber Berkas', eventLabel(rec.election_type)],
        ['Kelompok Sheet', sheetLabel(rec.sheet_group)],
        ['Provinsi', rec.province || 'Sulawesi Selatan'],
        ['Kabupaten / Kota', rec.district],
        ['Kecamatan', rec.subdistrict],
        ['Desa / Kelurahan', rec.village],
        ['No. TPS', rec.tps_number],
        ['Jenis Kelamin', genderLabel(rec.gender)],
        ['Agama', rec.religion],
        ['NIK (Internal)', rec.nik],
        ['Tempat / Tanggal Lahir (Internal)', rec.birth_info],
        [
            'No. HP / WhatsApp (Internal)',
            rec.phone
                ? `<a href="${safeHref(UI.waLink(rec.phone))}" target="_blank" rel="noopener">+${esc(rec.phone)}</a>`
                : '',
            true,
        ],
        [
            'Email (Internal)',
            rec.email ? `<a href="${safeHref('mailto:' + rec.email)}">${esc(rec.email)}</a>` : '',
            true,
        ],
        ['Alamat Rumah (Internal)', rec.address],
        ['Pengalaman Kepemiluan', rec.election_experience],
        ['Pengalaman Organisasi', rec.org_experience],
    ]
        .filter(([, val]) => val !== '' && val !== null && val !== undefined)
        .map(
            ([label, val, isRawHtml]) =>
                `<div class="dl__row"><dt>${esc(label)}</dt><dd>${isRawHtml ? val : esc(val)}</dd></div>`
        )
        .join('');

    const bodyEl = $('#drawerBody');
    if (bodyEl) {
        bodyEl.innerHTML = `
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:14px;">
                <span class="adhoc-badge ${esc(evMeta.badgeClass)}">${esc(eventLabel(rec.election_type))}</span>
                <span class="adhoc-sheet-tag">Sheet: ${esc(sheetLabel(rec.sheet_group))}</span>
                <span class="adhoc-sheet-tag" style="background:#fff7ed; color:#9a3412;">Data Internal (PII tidak tayang di publik)</span>
            </div>
            <dl class="dl">${dlRows}</dl>
            <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--border, var(--line)); display: flex; justify-content: flex-end; gap: 8px;">
                <button class="btn btn--danger" id="btnAdhocDeleteInDrawer" type="button" data-adhoc-delete="${esc(rec.id)}">Hapus</button>
                <button class="btn btn--primary" id="btnAdhocEditInDrawer" type="button" data-adhoc-edit="${esc(rec.id)}">Edit Data Adhoc</button>
            </div>
        `;
    }

    drawer.hidden = false;
    document.body.classList.add('drawer-open');
    document.body.style.overflow = 'hidden';
}

/* ---------- Modal Tambah / Edit Adhoc ---------- */

function syncSheetGroupOptions(electionType, selectedGroup = '') {
    const sel = $('#aSheetGroup');
    if (!sel) return;
    const sheets = ADHOC_EVENTS[electionType]?.sheets || ADHOC_EVENTS.PEMILU_2024.sheets;
    sel.innerHTML = sheets
        .map(
            (s) =>
                `<option value="${esc(s.value)}"${s.value === selectedGroup ? ' selected' : ''}>${esc(s.fullLabel)}</option>`
        )
        .join('');
    if (!selectedGroup || !sheets.some((s) => s.value === selectedGroup)) {
        sel.value = sheets[0].value;
    }
}

function setSelectOrAppend(selectEl, val) {
    if (!selectEl) return;
    const v = String(val || '').trim();
    if (!v) {
        selectEl.value = '';
        return;
    }
    const found = [...selectEl.options].find((o) => o.value.toLowerCase() === v.toLowerCase());
    if (found) {
        selectEl.value = found.value;
    } else {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        selectEl.appendChild(opt);
        selectEl.value = v;
    }
}

function openAdhocModal(rec = null) {
    const modal = $('#modalAdhocForm');
    const form = $('#adhocForm');
    if (!modal || !form) return;

    form.reset();
    $('#aId').value = rec?.id || '';
    $('#aVersion').value = rec?.version != null ? String(rec.version) : '';
    $('#adhocModalTitle').textContent = rec ? 'Edit Pengawas Adhoc' : 'Tambah Pengawas Adhoc';

    const election = rec?.election_type || adhocState.election_type || 'PEMILU_2024';
    const sheet =
        rec?.sheet_group ||
        adhocState.sheet_group ||
        ADHOC_EVENTS[election]?.sheets?.[0]?.value ||
        'KECAMATAN';

    $('#aElection').value = election;
    syncSheetGroupOptions(election, sheet);

    setSelectOrAppend($('#aDistrict'), rec?.district || adhocState.district || '');
    $('#aSubdistrict').value = rec?.subdistrict || (!rec ? adhocState.subdistrict : '') || '';
    $('#aVillage').value = rec?.village || '';
    $('#aTps').value = rec?.tps_number || '';
    $('#aName').value = rec?.name || '';
    $('#aGender').value = rec?.gender || '';
    setSelectOrAppend($('#aReligion'), rec?.religion || '');
    $('#aNik').value = rec?.nik || '';
    $('#aBirth').value = rec?.birth_info || '';
    $('#aPhone').value = rec?.phone || '';
    $('#aEmail').value = rec?.email || '';
    $('#aAddress').value = rec?.address || '';
    $('#aExpPemilu').value = rec?.election_experience || '';
    $('#aExpOrg').value = rec?.org_experience || '';

    modal.hidden = false;
    document.body.style.overflow = 'hidden';
}

function closeAdhocModal() {
    const modal = $('#modalAdhocForm');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if ($('#drawer')?.hidden) {
        document.body.style.overflow = '';
    }
}

async function saveAdhocForm() {
    const id = $('#aId').value.trim();
    const version = Number($('#aVersion').value);
    const isEdit = Boolean(id);

    const payload = {
        election_type: $('#aElection').value,
        sheet_group: $('#aSheetGroup').value,
        district: $('#aDistrict').value.trim(),
        subdistrict: $('#aSubdistrict').value.trim(),
        village: $('#aVillage').value.trim(),
        tps_number: $('#aTps').value.trim(),
        name: $('#aName').value.trim(),
        gender: $('#aGender').value,
        religion: $('#aReligion').value,
        nik: $('#aNik').value.trim(),
        birth_info: $('#aBirth').value.trim(),
        phone: $('#aPhone').value.trim(),
        email: $('#aEmail').value.trim(),
        address: $('#aAddress').value.trim(),
        election_experience: $('#aExpPemilu').value.trim(),
        org_experience: $('#aExpOrg').value.trim(),
    };

    if (!payload.district || !payload.name) {
        UI.toast('Kabupaten/Kota dan Nama Lengkap wajib diisi.', 'warn');
        return;
    }

    UI.showLoadingModal(
        isEdit ? 'Menyimpan Data Adhoc' : 'Menambah Data Adhoc',
        'Menyimpan perubahan ke database Supabase…'
    );

    try {
        const url = isEdit ? `/api/adhoc/${encodeURIComponent(id)}` : '/api/adhoc';
        const method = isEdit ? 'PATCH' : 'POST';
        const body = isEdit ? { ...payload, version } : payload;

        const { ok, status, data } = await fetchJson(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        if (status === 409) {
            UI.toast('Konflik versi: data sudah diubah pengguna lain. Memuat ulang…', 'warn');
            closeAdhocModal();
            await loadAdhocView({ force: true });
            return;
        }

        if (!ok) {
            UI.toast(data?.error || 'Gagal menyimpan data Adhoc.', 'error');
            return;
        }

        closeAdhocModal();
        UI.toast(
            isEdit ? 'Data Pengawas Adhoc berhasil diperbarui.' : 'Data Pengawas Adhoc berhasil ditambahkan.',
            'success'
        );
        await loadAdhocView({ force: true });
    } catch (err) {
        console.error('[adhoc] saveAdhocForm error:', err);
        UI.toast('Kesalahan koneksi saat menyimpan data Adhoc.', 'error');
    } finally {
        UI.hideLoadingModal();
    }
}

async function deleteAdhocRecord(id) {
    const rec = adhocState.items.find((r) => r.id === id);
    if (!rec) return;

    const okConfirm = window.confirm(
        `Hapus data Pengawas Adhoc berikut secara permanen?\n\n` +
            `Nama: ${rec.name}\n` +
            `Kelompok: ${eventLabel(rec.election_type)} — Sheet: ${sheetLabel(rec.sheet_group)}\n` +
            `Wilayah: ${[rec.district, rec.subdistrict, rec.village].filter(Boolean).join(', ')}`
    );
    if (!okConfirm) return;

    UI.showLoadingModal('Menghapus Data Adhoc', `Menghapus ${rec.name} dari database…`);
    try {
        const qv = rec.version != null ? `?version=${encodeURIComponent(rec.version)}` : '';
        const { ok, data } = await fetchJson(`/api/adhoc/${encodeURIComponent(id)}${qv}`, {
            method: 'DELETE',
        });
        if (!ok) {
            UI.toast(data?.error || 'Gagal menghapus data Adhoc.', 'error');
            return;
        }
        UI.closeDrawer();
        UI.toast(`Data ${rec.name} berhasil dihapus.`, 'success');
        if (adhocState.items.length === 1 && adhocState.page > 0) {
            adhocState.page -= 1;
        }
        await loadAdhocView({ force: true });
    } catch (err) {
        console.error('[adhoc] deleteAdhocRecord error:', err);
        UI.toast('Kesalahan koneksi saat menghapus data Adhoc.', 'error');
    } finally {
        UI.hideLoadingModal();
    }
}

/* ---------- Ekspor Excel Adhoc (Terpisah per Sheet Asli) ---------- */

function ensureXlsxLib() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js';
        script.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('XLSX tidak tersedia')));
        script.onerror = () => reject(new Error('Gagal memuat SheetJS'));
        document.head.appendChild(script);
    });
}

function mapAdhocExportRow(r, idx) {
    return {
        No: idx + 1,
        Event: eventLabel(r.election_type),
        'Kelompok Sheet': sheetLabel(r.sheet_group),
        'Kabupaten / Kota': r.district || '',
        Kecamatan: r.subdistrict || '',
        'Desa / Kelurahan': r.village || '',
        'No. TPS': r.tps_number || '',
        'Nama Lengkap': r.name || '',
        'Jenis Kelamin': genderLabel(r.gender),
        Agama: r.religion || '',
        NIK: r.nik || '',
        'Tempat / Tgl Lahir': r.birth_info || '',
        'No. HP / Telp': r.phone || '',
        Email: r.email || '',
        'Alamat Rumah': r.address || '',
        'Pengalaman Kepemiluan': r.election_experience || '',
        'Pengalaman Organisasi': r.org_experience || '',
    };
}

export async function exportAdhocExcel() {
    UI.showLoadingModal('Mengekspor Excel Adhoc', 'Mengambil data terfilter dari server…');
    try {
        const [xlsxLib, res] = await Promise.all([
            ensureXlsxLib(),
            fetchJson('/api/adhoc/export?' + buildFilterParams().toString()),
        ]);

        if (!res.ok || !res.data?.ok) {
            UI.toast(res.data?.error || 'Gagal mengekspor data Adhoc.', 'error');
            return;
        }

        const items = res.data.items || [];
        if (!items.length) {
            UI.toast('Tidak ada data Adhoc untuk diekspor.', 'warn');
            return;
        }

        const wb = xlsxLib.utils.book_new();
        const buckets = new Map();
        for (const item of items) {
            const key = `${item.election_type}|${item.sheet_group}`;
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(item);
        }

        const sheetNames = {
            'PEMILU_2024|KECAMATAN': 'Pemilu - Kecamatan',
            'PEMILU_2024|KELURAHANDESA': 'Pemilu - Kel Desa',
            'PEMILIHAN_2024|PANWASCAM': 'Pemilihan - PANWASCAM',
            'PEMILIHAN_2024|PKD': 'Pemilihan - PKD',
            'PEMILIHAN_2024|PTPS': 'Pemilihan - PTPS',
        };

        for (const [key, rows] of buckets.entries()) {
            const ws = xlsxLib.utils.json_to_sheet(rows.map(mapAdhocExportRow));
            const sName = (sheetNames[key] || key.replace('|', ' ')).slice(0, 31);
            xlsxLib.utils.book_append_sheet(wb, ws, sName);
        }

        const slugParts = ['adhoc'];
        if (adhocState.election_type) slugParts.push(adhocState.election_type.toLowerCase());
        if (adhocState.sheet_group) slugParts.push(adhocState.sheet_group.toLowerCase());
        if (adhocState.district) slugParts.push(adhocState.district.toLowerCase().replace(/\s+/g, '-'));
        slugParts.push(new Date().toISOString().slice(0, 10));

        xlsxLib.writeFile(wb, `${slugParts.join('-')}.xlsx`);
        UI.toast(`Berhasil mengekspor ${fmtNum(items.length)} baris Adhoc ke Excel.`, 'success');
    } catch (err) {
        console.error('[adhoc] exportAdhocExcel error:', err);
        UI.toast('Gagal mengekspor Excel: ' + err.message, 'error');
    } finally {
        UI.hideLoadingModal();
    }
}

/* ---------- Load Utama View Adhoc ---------- */

async function loadPageOnly() {
    const seq = ++adhocState.reqSeq;
    adhocState.loading = true;
    renderAdhocTable();

    try {
        const res = await fetchJson('/api/adhoc?' + buildFilterParams({ includePaging: true }).toString());
        if (seq !== adhocState.reqSeq) return;

        if (!res.ok || !res.data?.ok) {
            UI.toast(res.data?.error || 'Gagal memuat daftar Pengawas Adhoc.', 'error');
            adhocState.items = [];
            adhocState.total = 0;
        } else {
            adhocState.items = res.data.items || [];
            adhocState.total = Number(res.data.total || 0);
        }
    } catch (err) {
        if (seq !== adhocState.reqSeq) return;
        console.error('[adhoc] loadPageOnly error:', err);
        UI.toast('Gagal terhubung ke server Adhoc.', 'error');
    } finally {
        if (seq === adhocState.reqSeq) {
            adhocState.loading = false;
            renderAdhocTable();
        }
    }
}

export async function loadAdhocView({ force = false } = {}) {
    const seq = ++adhocState.reqSeq;
    adhocState.loading = true;
    renderAdhocTable();

    try {
        const sumParams = new URLSearchParams();
        if (adhocState.election_type) sumParams.set('election_type', adhocState.election_type);
        if (adhocState.sheet_group) sumParams.set('sheet_group', adhocState.sheet_group);
        if (adhocState.district) sumParams.set('district', adhocState.district);

        const [sumRes, pageRes] = await Promise.all([
            fetchJson('/api/adhoc/summary?' + sumParams.toString()),
            fetchJson('/api/adhoc?' + buildFilterParams({ includePaging: true }).toString()),
        ]);

        if (seq !== adhocState.reqSeq) return;

        if (sumRes.ok && sumRes.data?.summary) {
            adhocState.summary = sumRes.data.summary;
            renderGroupCards(adhocState.summary);
            renderWilayahFilters(adhocState.summary);
            await renderAdhocCharts(adhocState.summary);
        } else {
            UI.toast(sumRes.data?.error || 'Gagal memuat ringkasan Adhoc.', 'error');
        }

        if (pageRes.ok && pageRes.data?.ok) {
            adhocState.items = pageRes.data.items || [];
            adhocState.total = Number(pageRes.data.total || 0);
            adhocState.loadedOnce = true;
        } else {
            UI.toast(pageRes.data?.error || 'Gagal memuat daftar Pengawas Adhoc.', 'error');
            adhocState.items = [];
            adhocState.total = 0;
        }

        if (force) {
            UI.toast('Data Pengawas Adhoc diperbarui.', 'info');
        }
    } catch (err) {
        if (seq !== adhocState.reqSeq) return;
        console.error('[adhoc] loadAdhocView error:', err);
        UI.toast('Gagal memuat data Pengawas Adhoc: ' + err.message, 'error');
    } finally {
        if (seq === adhocState.reqSeq) {
            adhocState.loading = false;
            renderAdhocTable();
        }
    }
}

/* ---------- Event Binding ---------- */

export function initAdhoc() {
    if (adhocState.bound) return;
    adhocState.bound = true;

    // Ambil total badge secara ringan di background
    refreshAdhocBadge();

    // Tombol "Semua Adhoc"
    $('#btnAdhocAll')?.addEventListener('click', () => {
        adhocState.election_type = '';
        adhocState.sheet_group = '';
        adhocState.page = 0;
        loadAdhocView();
    });

    // Klik kartu event total atau pill sheet
    $('#view-adhoc')?.addEventListener('click', (e) => {
        const selectBtn = e.target.closest('[data-adhoc-select]');
        if (selectBtn) {
            const [evType = '', shGroup = ''] = (selectBtn.dataset.adhocSelect || '|').split('|');
            adhocState.election_type = evType;
            adhocState.sheet_group = shGroup;
            adhocState.page = 0;
            loadAdhocView();
            return;
        }

        const editBtn = e.target.closest('[data-adhoc-edit]');
        if (editBtn) {
            const rec = adhocState.items.find((r) => r.id === editBtn.dataset.adhocEdit);
            if (rec) openAdhocModal(rec);
            return;
        }

        const delBtn = e.target.closest('[data-adhoc-delete]');
        if (delBtn) {
            deleteAdhocRecord(delBtn.dataset.adhocDelete);
            return;
        }

        const sortTh = e.target.closest('th[data-adhoc-sort]');
        if (sortTh) {
            const key = sortTh.dataset.adhocSort;
            if (adhocState.sortKey === key) {
                adhocState.sortDir = adhocState.sortDir === 'asc' ? 'desc' : 'asc';
            } else {
                adhocState.sortKey = key;
                adhocState.sortDir = 'asc';
            }
            adhocState.page = 0;
            loadPageOnly();
            return;
        }

        if (e.target.closest('a') || e.target.closest('button')) return;
        const tr = e.target.closest('tr[data-adhoc-id]');
        if (tr) {
            const rec = adhocState.items.find((r) => r.id === tr.dataset.adhocId);
            if (rec) openAdhocDrawer(rec);
        }
    });

    $('#adhocGrid')?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const tr = e.target.closest('tr[data-adhoc-id]');
        if (!tr) return;
        e.preventDefault();
        const rec = adhocState.items.find((r) => r.id === tr.dataset.adhocId);
        if (rec) openAdhocDrawer(rec);
    });

    // Tombol edit & hapus dari dalam drawer
    $('#drawer')?.addEventListener('click', (e) => {
        const editBtn = e.target.closest('#btnAdhocEditInDrawer');
        if (editBtn) {
            const rec = adhocState.items.find((r) => r.id === editBtn.dataset.adhocEdit);
            UI.closeDrawer();
            if (rec) openAdhocModal(rec);
            return;
        }
        const delBtn = e.target.closest('#btnAdhocDeleteInDrawer');
        if (delBtn) {
            deleteAdhocRecord(delBtn.dataset.adhocDelete);
        }
    });

    // Filter pencarian, Kab/Kota, Kecamatan, Reset
    $('#adhocSearch')?.addEventListener(
        'input',
        debounce((e) => {
            adhocState.q = e.target.value;
            adhocState.page = 0;
            loadPageOnly();
        }, 280)
    );

    $('#adhocDistrict')?.addEventListener('change', (e) => {
        adhocState.district = e.target.value;
        adhocState.subdistrict = '';
        adhocState.page = 0;
        loadAdhocView();
    });

    $('#adhocSubdistrict')?.addEventListener('change', (e) => {
        adhocState.subdistrict = e.target.value;
        adhocState.page = 0;
        loadPageOnly();
    });

    $('#btnAdhocReset')?.addEventListener('click', () => {
        adhocState.election_type = '';
        adhocState.sheet_group = '';
        adhocState.district = '';
        adhocState.subdistrict = '';
        adhocState.q = '';
        adhocState.page = 0;
        const searchEl = $('#adhocSearch');
        if (searchEl) searchEl.value = '';
        loadAdhocView();
        UI.toast('Filter Pengawas Adhoc dikosongkan.', 'info');
    });

    // Pager
    $('#adhocPageSize')?.addEventListener('change', (e) => {
        adhocState.pageSize = Number(e.target.value) || 50;
        adhocState.page = 0;
        loadPageOnly();
    });

    $('#adhocPrevPage')?.addEventListener('click', () => {
        if (adhocState.page > 0) {
            adhocState.page -= 1;
            loadPageOnly();
        }
    });

    $('#adhocNextPage')?.addEventListener('click', () => {
        if ((adhocState.page + 1) * adhocState.pageSize < adhocState.total) {
            adhocState.page += 1;
            loadPageOnly();
        }
    });

    // Ekspor & Tambah
    $('#btnAdhocExport')?.addEventListener('click', () => exportAdhocExcel());
    $('#btnAdhocAdd')?.addEventListener('click', () => openAdhocModal(null));

    // Modal CRUD
    $('#aElection')?.addEventListener('change', (e) => {
        syncSheetGroupOptions(e.target.value);
    });

    $('#modalAdhocForm')?.addEventListener('click', (e) => {
        if (e.target.hasAttribute('data-close-adhoc-modal')) {
            closeAdhocModal();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAdhocModal();
    });

    $('#adhocForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveAdhocForm();
    });
}
