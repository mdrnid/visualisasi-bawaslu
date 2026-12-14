/**
 * scripts/import-adhoc-xlsx.mjs
 *
 * ETL Pembersih & Impor Data Pengawas Adhoc 2024 (PEMILU 2024 & PEMILIHAN 2024)
 * ke Supabase Postgres (schema api, tabel adhoc_personnel).
 *
 * Pengelompokan persis mengikuti file & sheet asli:
 * - PEMILU_2024:
 *     - KECAMATAN     (sheet "KECAMATAN")
 *     - KELURAHANDESA (sheet "KELURAHANDESA")
 * - PEMILIHAN_2024:
 *     - PANWASCAM     (sheet "PANWASCAM ")
 *     - PKD           (sheet "PKD ")
 *     - PTPS          (sheet "PTPS")
 *
 * Penggunaan:
 *   node scripts/import-adhoc-xlsx.mjs            (dry-run / simulasi)
 *   node scripts/import-adhoc-xlsx.mjs --commit   (eksekusi upsert ke Supabase)
 */
import fs from 'node:fs';
import path from 'node:path';
import XLSX from 'xlsx';
import { supabaseAdmin, isDbConfigured } from '../lib/db.js';
import { normKabkota, normName, normPhone, isBlank } from '../assets/js/schema.js';

const DEFAULT_DATA_DIR = 'D:/Website/Data Terbaru';
const FILE_PEMILU = path.join(DEFAULT_DATA_DIR, 'REKAP SULSEL- 24 Kab-Kota-Data Pengawas Adhoc PEMILU_2024.xlsx');
const FILE_PEMILIHAN = path.join(DEFAULT_DATA_DIR, 'REKAP SULSEL-24 Kab-Kota-Data Pengawas Adhoc PEMILIHAN_2024.xlsx');

const isCommit = process.argv.includes('--commit');

function cleanStr(v) {
    if (v === null || v === undefined) return '';
    return String(v).replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

function cleanSingleLine(v) {
    return cleanStr(v).replace(/\s+/g, ' ').trim();
}

function cleanDistrict(raw) {
    const s = cleanSingleLine(raw);
    if (!s || isBlank(s)) return '';
    const stripped = s
        .replace(/^bawaslu\s+(kabupaten|kab\.?|kota)\s+/i, '')
        .replace(/^(kabupaten|kab\.?)\s+/i, '')
        .replace(/\bkab\/kota\b/i, '')
        .trim();
    if (!stripped) return '';
    return normKabkota(stripped);
}

function cleanSubdistrict(raw) {
    const s = cleanSingleLine(raw);
    if (!s || isBlank(s)) return '';
    return s.replace(/^kecamatan\s+/i, '').replace(/^kec\.?\s+/i, '').trim();
}

function cleanVillage(raw) {
    const s = cleanSingleLine(raw);
    if (!s || isBlank(s)) return '';
    return s;
}

function cleanTps(raw) {
    const s = cleanSingleLine(raw);
    if (!s || isBlank(s)) return '';
    return s;
}

function cleanGender(raw) {
    const s = cleanSingleLine(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return null;
    if (['L', 'LK', 'LAKI', 'LAKILAKI', 'LAKILAKII', 'LAKI2', 'LKAILAKI', 'PRIA', 'MALE', 'M'].includes(s)) return 'L';
    if (['P', 'PR', 'PEREMPUAN', 'PERMPUAN', 'WANITA', 'FEMALE', 'F', 'W'].includes(s)) return 'P';
    return null;
}

function cleanReligion(raw) {
    const s = cleanSingleLine(raw).toUpperCase().replace(/[^A-Z/]/g, '');
    if (!s || s === '-') return null;
    if (['ISLAM', 'LSLAM', 'MUSLIM'].includes(s)) return 'Islam';
    if (['KRISTEN', 'KERISTEN', 'KRISTENPROTESTAN', 'PROTESTAN'].includes(s)) return 'Kristen';
    if (['KATOLIK', 'KATHOLIK', 'KHATOLIK'].includes(s)) return 'Katolik';
    if (s.startsWith('HINDU')) return 'Hindu';
    if (['BUDDHA', 'BUDHA'].includes(s)) return 'Buddha';
    if (['KONGHUCU', 'KHONGHUCU'].includes(s)) return 'Konghucu';
    return null;
}

function cleanNik(raw) {
    const digits = cleanSingleLine(raw).replace(/\D/g, '');
    return digits || null;
}

function cleanEmail(raw) {
    let s = cleanSingleLine(raw);
    if (!s || isBlank(s)) return null;
    s = s.replace(/\s+/g, '').toLowerCase();
    return s || null;
}

function cleanPhoneVal(raw) {
    const s = cleanSingleLine(raw).replace(/^:+/, '');
    if (!s || isBlank(s)) return null;
    const n = normPhone(s, '62');
    return n || null;
}

function fillMerges(ws, grid) {
    const merges = ws['!merges'] || [];
    const filled = grid.map((r) => [...r]);
    for (const m of merges) {
        const val = filled[m.s.r]?.[m.s.c];
        for (let r = m.s.r; r <= m.e.r; r++) {
            if (!filled[r]) continue;
            for (let c = m.s.c; c <= m.e.c; c++) {
                if (r === m.s.r && c === m.s.c) continue;
                if (filled[r][c] === '' || filled[r][c] == null) {
                    filled[r][c] = val;
                }
            }
        }
    }
    return filled;
}

function mapAdhocHeaderCell(raw) {
    const n = cleanSingleLine(raw).toUpperCase().replace(/[^A-Z0-9/ ]/g, '').trim();
    if (!n) return null;
    if (/^NO\.?$/.test(n)) return 'no';
    if (n === 'NAMA' || n === 'NAMA LENGKAP') return 'name';
    if (n === 'ALAMAT') return 'address';
    if (/TELEPON|HP\/WA|TELP|NO HP/.test(n)) return 'phone';
    if (n === 'TPS') return 'tps';
    if (/DESA|KELURAHAN/.test(n)) return 'village';
    if (n === 'KECAMATAN') return 'subdistrict';
    if (/KAB/.test(n)) return 'district';
    if (n === 'PROVINSI') return 'province';
    if (/EMAIL/.test(n)) return 'email';
    if (n === 'NIK') return 'nik';
    if (n === 'AGAMA') return 'religion';
    if (/JENIS KELAMIN/.test(n)) return 'gender';
    if (/TGL LAHIR|TANGGAL LAHIR/.test(n)) return 'birth_info';
    if (/KEPEMILUAN/.test(n)) return 'election_experience';
    if (/ORGANISASI/.test(n)) return 'org_experience';
    return null;
}

function buildRowColMap(row) {
    const map = {};
    let hits = 0;
    row.forEach((cell, idx) => {
        const key = mapAdhocHeaderCell(cell);
        if (key && map[key] === undefined) {
            map[key] = idx;
            hits++;
        }
    });
    return { map, hits };
}

function extractBannerDistrict(text) {
    const m = text.match(/BAWASLU\s+(?:KABUPATEN|KAB\.?|KOTA)\s+([A-Z\s'.]+)/i);
    if (!m) return '';
    return cleanDistrict(m[1]);
}

function parsePemiluWorkbook(filePath) {
    const wb = XLSX.readFile(filePath, { cellDates: true });
    const records = [];
    const stats = {
        KECAMATAN: { imported: 0, skippedShiftedPkd: 0, mergedContinuations: 0, skippedEmpty: 0 },
        KELURAHANDESA: { imported: 0, skippedEmpty: 0 },
    };

    for (const sheetName of wb.SheetNames) {
        const sheetGroup = sheetName.trim().toUpperCase();
        if (sheetGroup !== 'KECAMATAN' && sheetGroup !== 'KELURAHANDESA') continue;

        const ws = wb.Sheets[sheetName];
        const rawGrid = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        const grid = fillMerges(ws, rawGrid);

        // Cari baris header utama
        let headerIdx = -1;
        let col = {};
        for (let i = 0; i < Math.min(10, grid.length); i++) {
            const res = buildRowColMap(grid[i]);
            if (res.hits >= 5) {
                headerIdx = i;
                col = res.map;
                break;
            }
        }
        if (headerIdx < 0) throw new Error(`Header tidak ditemukan pada sheet ${sheetName}`);

        let lastDistrict = '';
        let lastSubdistrict = '';
        let lastRecord = null;

        for (let i = headerIdx + 1; i < grid.length; i++) {
            const r = grid[i];
            const rRaw = rawGrid[i];
            const excelRow = i + 1;

            const nonEmpty = rRaw.some((c) => cleanSingleLine(c) !== '');
            if (!nonEmpty) {
                stats[sheetGroup].skippedEmpty++;
                continue;
            }

            // Deteksi baris sambungan teks pengalaman (tidak ada nama & NIK di baris mentah, hanya ada pengalaman)
            const rawName = cleanSingleLine(rRaw[col.name]);
            const rawNik = cleanSingleLine(rRaw[col.nik]);
            const rawExpPemilu = col.election_experience !== undefined ? cleanStr(rRaw[col.election_experience]) : '';
            const rawExpOrg = col.org_experience !== undefined ? cleanStr(rRaw[col.org_experience]) : '';

            if (!rawName && !rawNik && (rawExpPemilu || rawExpOrg) && lastRecord) {
                if (rawExpPemilu) {
                    lastRecord.election_experience = lastRecord.election_experience
                        ? `${lastRecord.election_experience}\n${rawExpPemilu}`
                        : rawExpPemilu;
                }
                if (rawExpOrg) {
                    lastRecord.org_experience = lastRecord.org_experience
                        ? `${lastRecord.org_experience}\n${rawExpOrg}`
                        : rawExpOrg;
                }
                if (stats[sheetGroup].mergedContinuations !== undefined) {
                    stats[sheetGroup].mergedContinuations++;
                }
                continue;
            }

            // Deteksi 22 baris PKD Parepare yang nyasar ke sheet KECAMATAN (bergeser 1 kolom ke kanan -> email masuk kolom AGAMA)
            if (sheetGroup === 'KECAMATAN' && col.religion !== undefined) {
                const agamaCell = cleanSingleLine(r[col.religion]);
                const genderCell = cleanSingleLine(r[col.gender]);
                if (/@/.test(agamaCell) || (/^(ISLAM|KRISTEN|KATOLIK|HINDU)$/i.test(genderCell) && !cleanGender(genderCell))) {
                    stats.KECAMATAN.skippedShiftedPkd++;
                    continue;
                }
            }

            const name = cleanSingleLine(r[col.name]);
            if (!name || isBlank(name)) {
                stats[sheetGroup].skippedEmpty++;
                continue;
            }

            // Carry-forward Kab/Kota & Kecamatan bila tidak di-merge (mis. Barru)
            const rawDistrictCell = cleanDistrict(r[col.district]);
            if (rawDistrictCell) {
                if (rawDistrictCell !== lastDistrict) {
                    lastDistrict = rawDistrictCell;
                    lastSubdistrict = '';
                }
            }
            const district = rawDistrictCell || lastDistrict;

            const rawSubCell = cleanSubdistrict(r[col.subdistrict]);
            if (rawSubCell) lastSubdistrict = rawSubCell;
            const subdistrict = rawSubCell || lastSubdistrict || null;

            const village = col.village !== undefined ? (cleanVillage(r[col.village]) || null) : null;

            const rec = {
                source_key: `PEMILU_2024:${sheetGroup}:R${excelRow}`,
                election_type: 'PEMILU_2024',
                sheet_group: sheetGroup,
                province: 'Sulawesi Selatan',
                district: district || 'Sulawesi Selatan',
                subdistrict,
                village,
                tps_number: null,
                name: normName(name),
                gender: cleanGender(r[col.gender]),
                religion: cleanReligion(r[col.religion]),
                nik: cleanNik(r[col.nik]),
                birth_info: col.birth_info !== undefined ? (cleanSingleLine(r[col.birth_info]) || null) : null,
                phone: cleanPhoneVal(r[col.phone]),
                email: cleanEmail(r[col.email]),
                address: col.address !== undefined ? (cleanSingleLine(r[col.address]) || null) : null,
                election_experience: rawExpPemilu && !isBlank(rawExpPemilu) ? rawExpPemilu : null,
                org_experience: rawExpOrg && !isBlank(rawExpOrg) ? rawExpOrg : null,
                is_published: true,
            };

            records.push(rec);
            lastRecord = rec;
            stats[sheetGroup].imported++;
        }
    }

    return { records, stats };
}

function parsePemilihanWorkbook(filePath) {
    const wb = XLSX.readFile(filePath, { cellDates: true });
    const records = [];
    const stats = {
        PANWASCAM: { imported: 0, skippedBanners: 0, skippedHeaders: 0, skippedEmpty: 0 },
        PKD: { imported: 0, skippedBanners: 0, skippedHeaders: 0, skippedEmpty: 0 },
        PTPS: { imported: 0, skippedBanners: 0, skippedHeaders: 0, skippedEmpty: 0 },
    };

    for (const sheetName of wb.SheetNames) {
        const sheetGroup = sheetName.trim().toUpperCase();
        if (!stats[sheetGroup]) continue;

        const ws = wb.Sheets[sheetName];
        const rawGrid = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        const grid = fillMerges(ws, rawGrid);

        let col = null;
        let bannerDistrict = '';
        let lastDistrict = '';
        let lastSubdistrict = '';

        for (let i = 0; i < grid.length; i++) {
            const rRaw = rawGrid[i];
            const r = grid[i];
            const excelRow = i + 1;

            const nonEmptyCells = rRaw.map(cleanSingleLine).filter(Boolean);
            if (nonEmptyCells.length === 0) {
                stats[sheetGroup].skippedEmpty++;
                continue;
            }

            // Deteksi baris header blok (tiap Kab/Kota punya header sendiri, termasuk Bantaeng yg jumlah kolomnya berbeda!)
            const headerCheck = buildRowColMap(rRaw);
            if (headerCheck.hits >= 4 && headerCheck.map.name !== undefined) {
                col = headerCheck.map;
                // Reset carry-forward wilayah saat ganti blok Kab/Kota (pakai bannerDistrict bila ada)
                lastDistrict = bannerDistrict;
                lastSubdistrict = '';
                stats[sheetGroup].skippedHeaders++;
                continue;
            }

            // Deteksi baris banner judul (mis. "DAFTAR NAMA PENGAWAS ADHOC..." atau "BAWASLU KAB. BANTAENG")
            const joined = nonEmptyCells.join(' ');
            if (nonEmptyCells.length <= 2 && /DAFTAR NAMA|BAWASLU\s+(KAB|KOTA)|PEMILIHAN KEPALA DAERAH/i.test(joined)) {
                const foundDist = extractBannerDistrict(joined);
                if (foundDist) {
                    bannerDistrict = foundDist;
                    lastDistrict = foundDist;
                    lastSubdistrict = '';
                } else if (/DAFTAR NAMA/i.test(joined)) {
                    // Mulai blok baru, bersihkan banner lama menunggu nama kab/kota baru atau isi kolom kab/kota
                    bannerDistrict = '';
                }
                stats[sheetGroup].skippedBanners++;
                continue;
            }

            if (!col) {
                stats[sheetGroup].skippedEmpty++;
                continue;
            }

            const name = cleanSingleLine(r[col.name]);
            if (!name || isBlank(name)) {
                stats[sheetGroup].skippedEmpty++;
                continue;
            }

            // Kab/Kota: cek kolom district (mengikuti header blok aktif, sehingga Bantaeng tidak geser!)
            const cellDistRaw = col.district !== undefined ? cleanSingleLine(r[col.district]) : '';
            const cellDist = cellDistRaw && !/@/.test(cellDistRaw) ? cleanDistrict(cellDistRaw) : '';
            if (cellDist) {
                if (cellDist !== lastDistrict) {
                    lastDistrict = cellDist;
                    lastSubdistrict = '';
                }
            }
            const district = cellDist || bannerDistrict || lastDistrict;

            const cellSub = col.subdistrict !== undefined ? cleanSubdistrict(r[col.subdistrict]) : '';
            if (cellSub) lastSubdistrict = cellSub;
            const subdistrict = cellSub || lastSubdistrict || null;

            const village = col.village !== undefined ? (cleanVillage(r[col.village]) || null) : null;
            const tps = col.tps !== undefined ? (cleanTps(r[col.tps]) || null) : null;

            records.push({
                source_key: `PEMILIHAN_2024:${sheetGroup}:R${excelRow}`,
                election_type: 'PEMILIHAN_2024',
                sheet_group: sheetGroup,
                province: 'Sulawesi Selatan',
                district: district || 'Sulawesi Selatan',
                subdistrict,
                village,
                tps_number: tps,
                name: normName(name),
                gender: null,
                religion: null,
                nik: null,
                birth_info: null,
                phone: col.phone !== undefined ? cleanPhoneVal(r[col.phone]) : null,
                email: col.email !== undefined ? cleanEmail(r[col.email]) : null,
                address: col.address !== undefined ? (cleanSingleLine(r[col.address]) || null) : null,
                election_experience: null,
                org_experience: null,
                is_published: true,
            });

            stats[sheetGroup].imported++;
        }
    }

    return { records, stats };
}

async function run() {
    console.log('==================================================================');
    console.log(`IMPOR DATA PENGAWAS ADHOC 2024 (${isCommit ? 'COMMIT KE SUPABASE' : 'DRY-RUN / SIMULASI'})`);
    console.log('==================================================================');

    for (const p of [FILE_PEMILU, FILE_PEMILIHAN]) {
        if (!fs.existsSync(p)) {
            console.error('FATAL: File Excel tidak ditemukan:', p);
            process.exit(1);
        }
    }

    const pemilu = parsePemiluWorkbook(FILE_PEMILU);
    const pemilihan = parsePemilihanWorkbook(FILE_PEMILIHAN);
    const allRecords = [...pemilu.records, ...pemilihan.records];

    console.log('\n[PEMILU 2024] Statistik parsing:', JSON.stringify(pemilu.stats, null, 2));
    console.log('[PEMILIHAN 2024] Statistik parsing:', JSON.stringify(pemilihan.stats, null, 2));
    console.log(`\nTOTAL RECORD BERSIH SIAP IMPOR: ${allRecords.length}`);

    // Validasi ringkas distribusi per (election_type, sheet_group) & cek district kosong/aneh
    const byGroup = new Map();
    const badDistricts = new Map();
    for (const r of allRecords) {
        const gKey = `${r.election_type} :: ${r.sheet_group}`;
        byGroup.set(gKey, (byGroup.get(gKey) || 0) + 1);
        if (!r.district || r.district === 'Sulawesi Selatan' || /@/.test(r.district)) {
            badDistricts.set(r.district || '(EMPTY)', (badDistricts.get(r.district || '(EMPTY)') || 0) + 1);
        }
    }
    console.log('\nDistribusi per Kelompok Sheet:');
    for (const [k, v] of byGroup.entries()) {
        console.log(`  - ${k.padEnd(34)}: ${v}`);
    }
    console.log('Cek anomali district (harus kosong):', Object.fromEntries(badDistricts));

    // Distribusi per Kab/Kota untuk masing-masing event
    for (const ev of ['PEMILU_2024', 'PEMILIHAN_2024']) {
        const dMap = new Map();
        for (const r of allRecords) {
            if (r.election_type !== ev) continue;
            dMap.set(r.district, (dMap.get(r.district) || 0) + 1);
        }
        console.log(`\nKab/Kota terdeteksi di ${ev} (${dMap.size} Kab/Kota):`);
        for (const [d, c] of [...dMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
            console.log(`  ${d.padEnd(18)}: ${c}`);
        }
    }

    if (!isCommit) {
        console.log('\n[DRY-RUN] Selesai simulasi. Jalankan dengan --commit untuk menulis ke Supabase.');
        return;
    }

    if (!isDbConfigured()) {
        console.error('FATAL: SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di .env');
        process.exit(1);
    }

    const BATCH_SIZE = 500;
    let uploaded = 0;
    for (let i = 0; i < allRecords.length; i += BATCH_SIZE) {
        const batch = allRecords.slice(i, i + BATCH_SIZE);
        const { error } = await supabaseAdmin
            .from('adhoc_personnel')
            .upsert(batch, { onConflict: 'source_key' });
        if (error) {
            console.error(`ERROR pada batch ${i}..${i + batch.length}:`, error);
            process.exit(1);
        }
        uploaded += batch.length;
        process.stdout.write(`\rProgress upsert: ${uploaded}/${allRecords.length} (${Math.round((uploaded / allRecords.length) * 100)}%)`);
    }
    console.log('\n\n[COMMIT] Seluruh batch berhasil di-upsert ke api.adhoc_personnel!');

    // Verifikasi via RPC get_adhoc_summary
    const { data: summary, error: sErr } = await supabaseAdmin.rpc('get_adhoc_summary');
    if (sErr) {
        console.error('Gagal memanggil RPC get_adhoc_summary:', sErr);
    } else {
        console.log('\n[VERIFIKASI RPC get_adhoc_summary]:');
        console.log(JSON.stringify({ total: summary.total, by_group: summary.by_group, district_count: summary.districts?.length }, null, 2));
    }
}

run().catch((err) => {
    console.error('[import-adhoc] FATAL:', err);
    process.exit(1);
});
