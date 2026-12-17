async function fetchJSON(url, opts) {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.errors?.join('; ') || res.statusText);
    return data;
}

let lastClimate = null;
let targetsDirty = false;
let thresholdsDirty = false;

function renderClimate(d) {
    lastClimate = d;
    document.getElementById('temp').textContent =
        d.current_t != null ? d.current_t.toFixed(1) : '—';
    document.getElementById('hum').textContent =
        d.current_h != null ? d.current_h.toFixed(1) : '—';
    document.getElementById('mode').textContent =
        d.mode === 'auto' ? 'автоматический' : 'ручной';
    for (const [name, info] of Object.entries(d.loads)) {
        const stateEl = document.getElementById('load-' + name);
        if (stateEl) {
            stateEl.textContent = info.on ? 'ВКЛ' : 'ВЫКЛ';
            stateEl.classList.toggle('on', info.on);
        }
    }
    const isAuto = d.mode === 'auto';
    document.getElementById('thresholds-block').hidden = !isAuto;
    document.getElementById('targets-block').hidden = !isAuto;
    document.querySelectorAll('.load-btn').forEach(b => b.hidden = isAuto);
    if (!thresholdsDirty) {
        document.getElementById('tmin').value = d.thresholds.tmin;
        document.getElementById('tmax').value = d.thresholds.tmax;
        document.getElementById('hmin').value = d.thresholds.hmin;
        document.getElementById('hmax').value = d.thresholds.hmax;
    }
    if (!targetsDirty) {
        document.getElementById('target-t').value = d.target_t ?? '';
        document.getElementById('target-h').value = d.target_h ?? '';
    }
}

async function loadClimate() {
    try {
        const d = await fetchJSON('/api/climate');
        renderClimate(d);
    } catch (e) { console.error(e); }
}

['tmin', 'tmax', 'hmin', 'hmax'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => { thresholdsDirty = true; });
});
['target-t', 'target-h'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => { targetsDirty = true; });
});

document.querySelectorAll('.load-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
        const name = btn.dataset.load;
        if (!lastClimate) return;
        const cur = lastClimate.loads[name]?.on ?? false;
        try {
            await fetchJSON('/api/loads/' + name, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({on: !cur})
            });
            await loadClimate();
        } catch (e) { console.error(e); }
    });
});

document.getElementById('toggle-mode').addEventListener('click', async () => {
    try {
        const cur = await fetchJSON('/api/mode');
        const next = cur.mode === 'auto' ? 'manual' : 'auto';
        await fetchJSON('/api/mode', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({mode: next})
        });
        targetsDirty = false;
        thresholdsDirty = false;
        await loadClimate();
    } catch (e) { alert('Ошибка: ' + e.message); }
});

document.getElementById('thresholds-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('thresholds-result');
    const payload = {
        tmin: document.getElementById('tmin').value,
        tmax: document.getElementById('tmax').value,
        hmin: document.getElementById('hmin').value,
        hmax: document.getElementById('hmax').value,
    };
    try {
        const d = await fetchJSON('/api/thresholds', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload)
        });
        out.textContent = d.message;
        out.style.color = 'green';
        thresholdsDirty = false;
        await loadClimate();
    } catch (err) {
        out.textContent = err.message;
        out.style.color = 'crimson';
    }
});

document.getElementById('targets-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = document.getElementById('targets-result');
    const t = document.getElementById('target-t').value;
    const h = document.getElementById('target-h').value;
    const payload = {};
    if (t !== '') payload.target_t = parseFloat(t);
    if (h !== '') payload.target_h = parseFloat(h);
    try {
        await fetchJSON('/api/target', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload)
        });
        out.textContent = 'Цели применены';
        out.style.color = 'green';
        targetsDirty = false;
        await loadClimate();
    } catch (err) {
        out.textContent = err.message;
        out.style.color = 'crimson';
    }
});

// ===== ЧАСТЬ СТУДЕНТА: НАЧАЛО =====
// ===== Блок «Обучение модели» =====
// ===== Блок «Обучение модели» =====

document.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("fine-tune-btn");
    const versionInput = document.getElementById("version-input");
    const statusBox = document.getElementById("training-status");
    const tableBody = document.querySelector("#training-log-table tbody");

    if (!btn || !statusBox || !tableBody) {
        console.warn("[training] элементы интерфейса не найдены");
        return;
    }

    function setStatus(text, cls) {
        statusBox.textContent = text;
        statusBox.classList.remove("success", "error");
        if (cls) statusBox.classList.add(cls);
    }

    function formatNumber(v) {
        if (v === null || v === undefined) return "—";
        return typeof v === "number" ? v.toFixed(4) : String(v);
    }

    function renderLogs(rows) {
        if (!rows || rows.length === 0) {
            tableBody.innerHTML =
                '<tr><td colspan="5">Записей пока нет</td></tr>';
            return;
        }
        tableBody.innerHTML = rows
            .map((r) => {
                const statusStr = String(r.status || "");
                const statusCls = statusStr.toUpperCase().startsWith("SUCCESS")
                    ? "status-success"
                    : "status-error";
                const date = r.timestamp
                    ? String(r.timestamp).replace("T", " ").slice(0, 19)
                    : "—";
                return (
                    `<tr>` +
                    `<td>${date}</td>` +
                    `<td>${r.model_version ?? "—"}</td>` +
                    `<td class="${statusCls}">${r.status ?? "—"}</td>` +
                    `<td>${formatNumber(r.inertia)}</td>` +
                    `<td>${formatNumber(r.silhouette)}</td>` +
                    `</tr>`
                );
            })
            .join("");
    }

    async function loadLogs() {
        try {
            const resp = await fetch("/api/logs?limit=20");
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const data = await resp.json();
            const rows = Array.isArray(data) ? data : data.logs || [];
            renderLogs(rows);
        } catch (e) {
            setStatus(`Не удалось загрузить журнал: ${e.message}`, "error");
        }
    }

    async function runFineTune() {
        btn.disabled = true;
        setStatus("Дообучение запущено...", null);

        try {
            const resp = await fetch("/api/train", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({}),
            });

            const data = await resp.json().catch(() => ({}));

            if (!resp.ok || String(data.status).toUpperCase() !== "SUCCESS") {
                const msg =
                    data.message ||
                    data.error ||
                    `Ошибка сервера (HTTP ${resp.status})`;
                setStatus(`Ошибка дообучения: ${msg}`, "error");
            } else {
                setStatus(
                    `Готово: версия ${data.model_version}, ` +
                        `inertia=${formatNumber(data.inertia)}, ` +
                        `silhouette=${formatNumber(data.silhouette)}, ` +
                        `добавлено=${data.added_records ?? "—"}`,
                    "success"
                );
            }
        } catch (e) {
            setStatus(`Сетевая ошибка: ${e.message}`, "error");
        } finally {
            btn.disabled = false;
            await loadLogs();
        }
    }

    btn.addEventListener("click", runFineTune);
    loadLogs();
});
// ===== ЧАСТЬ СТУДЕНТА: КОНЕЦ =====

loadClimate();
setInterval(loadClimate, 500);