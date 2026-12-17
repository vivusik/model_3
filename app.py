import pickle
import random
import sqlite3
from datetime import datetime
from pathlib import Path

import numpy as np
from sklearn.metrics import silhouette_score
from flask import Flask, jsonify, render_template, request

from climate import climate_bp
from data_gen import generate_batch, random_batch_size

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "meteo.db"
MODEL_PATH = BASE_DIR / "model.pkl"

app = Flask(__name__)
app.register_blueprint(climate_bp, url_prefix="/api")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def add_new_batch(n=None):
    """Генерация и запись в таблицу history новых показаний метеостанции."""
    if n is None:
        n = random_batch_size()
    rows = generate_batch(n)
    conn = get_db()
    cur = conn.cursor()
    cur.executemany(
        "INSERT INTO history (Temperature, Humidity) VALUES (?, ?)", rows
    )
    conn.commit()
    conn.close()
    return rows


def log_training(
    conn: sqlite3.Connection,
    model_version: str,
    status: str,
    inertia: float | None = None,
    silhouette: float | None = None,
):
    """Запись результата дообучения или ошибки в таблицу training_logs."""
    cur = conn.cursor()
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    cur.execute(
        """
        INSERT INTO training_logs (timestamp, model_version, status, inertia, silhouette)
        VALUES (?, ?, ?, ?, ?)
        """,
        (timestamp, model_version, status, inertia, silhouette),
    )
    conn.commit()


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/train", methods=["POST"])
def train_model():
    conn = get_db()
    next_version_str = "unknown"

    try:
        

        if not MODEL_PATH.exists():
            raise FileNotFoundError(f"Файл модели не найден: {MODEL_PATH}")

        with open(MODEL_PATH, "rb") as f:
            payload = pickle.load(f)

        model = payload["model"]
        current_version = int(payload.get("version", 1))
        next_version = current_version + 1
        next_version_str = f"v{next_version}"

        req_data = request.get_json(silent=True) or {}
        n = req_data.get("n") or request.args.get("n", type=int)
        added_rows = add_new_batch(n=n)

        cur = conn.cursor()
        cur.execute("SELECT Temperature, Humidity FROM history")
        rows = cur.fetchall()

        if len(rows) < model.n_clusters + 1:
            raise ValueError("Недостаточно данных в таблице history для расчета метрик.")

        X_all = np.array([[row["Temperature"], row["Humidity"]] for row in rows], dtype=float)
        # Берем батч новых данных для инкрементального дообучения (или всю выборку, если n=0)
        X_batch = np.array(added_rows, dtype=float) if added_rows else X_all

        model.partial_fit(X_batch)

        payload["model"] = model
        payload["version"] = next_version
        with open(MODEL_PATH, "wb") as f:
            pickle.dump(payload, f)

        labels = model.predict(X_all)
        # inertia_ на всей выборке (или model.inertia_ на последнем батче)
        inertia_val = round(float(model.inertia_), 4)
        silhouette_val = round(float(silhouette_score(X_all, labels)), 4)

        log_training(
            conn=conn,
            model_version=next_version_str,
            status="SUCCESS",
            inertia=inertia_val,
            silhouette=silhouette_val,
        )

        return jsonify({
            "status": "SUCCESS",
            "model_version": next_version_str,
            "added_records": len(added_rows),
            "total_records": len(X_all),
            "inertia": inertia_val,
            "silhouette": silhouette_val,
        }), 200

    except Exception as e:
        error_status = f"ERROR: {type(e).__name__}: {e}"
        log_training(
            conn=conn,
            model_version=next_version_str,
            status=error_status,
            inertia=None,
            silhouette=None,
        )
        return jsonify({
            "status": "ERROR",
            "model_version": next_version_str,
            "message": str(e),
        }), 500

    finally:
        conn.close()


@app.route("/api/logs", methods=["GET"])
def get_training_logs():
    """Возвращает последние записи журнала обучения в формате JSON."""
    limit = request.args.get("limit", default=10, type=int)
    conn = get_db()
    try:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT id, timestamp, model_version, status, inertia, silhouette
            FROM training_logs
            ORDER BY id DESC
            LIMIT ?
            """,
            (limit,),
        )
        rows = cur.fetchall()
        logs = [dict(row) for row in rows]
        return jsonify({"status": "SUCCESS", "logs": logs}), 200
    except Exception as e:
        return jsonify({"status": "ERROR", "message": str(e)}), 500
    finally:
        conn.close()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)

