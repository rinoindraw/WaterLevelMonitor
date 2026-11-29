import { useMemo, useState } from "react";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import HistoryDateRange from "../../../../components/HistoryDateRange/HistoryDateRange";
import HistoryFilter from "../../../../components/HistoryFilter/HistoryFilter";
import { HISTORY_PERIOD_OPTIONS } from "../../../../components/HistoryFilter/HistoryFilterConstants";
import { LoadingSpinner } from "../../../../components/LoadingState/LoadingState";
import StatusChip from "../../../../components/StatusChip/StatusChip";
import {
  buildHistoryCsv,
  downloadCsv,
} from "../../../../helpers/History/HistoryExport";
import { downloadHistoryPdf } from "../../../../helpers/History/HistoryPdf";
import {
  formatBucketTime,
  ALL_TIME_RANGE,
  getDateRange,
  type HistoryPeriod,
} from "../../../../helpers/History/HistoryRange";
import { UseThresholdStore } from "../../../../stores/Settings/ThresholdStore";
import { HistoryService } from "../../../../services/History/HistoryService";
import { UseHistoryPages } from "../../../../hooks/History/UseHistoryPages";
import {
  HISTORY_AVERAGE_PAGE_SIZE,
  HISTORY_LABEL,
  HISTORY_NODE,
  HISTORY_TABLE_FETCH_SIZE,
  HISTORY_TABLE_PAGE_SIZE,
  SENSORS,
  type SensorId,
} from "../../../../utils/constants/MonitorConstants";
import styles from "./DashboardHistoryTable.module.scss";

// Dua tabel: "data" = pembacaan Raw dengan filter dari–sampai tanggal;
// "average" = tab Harian/Bulanan/Tahunan. Unduhan menanyakan rentang tanggalnya
// sendiri lewat popup. Pembagian halaman ada di UseHistoryPages, dipakai
// bersama grafik.
const AVERAGE_PERIODS: HistoryPeriod[] = ["day", "month", "year"];

interface DashboardHistoryTableProps {
  kind: "data" | "average";
}

const DashboardHistoryTable = ({ kind }: DashboardHistoryTableProps) => {
  const [averagePeriod, setAveragePeriod] = useState<HistoryPeriod>("day");
  const period: HistoryPeriod = kind === "data" ? "raw" : averagePeriod;
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const { start, end } = useMemo(
    () => (kind === "data" ? getDateRange(from, to) : ALL_TIME_RANGE),
    [kind, from, to],
  );
  const pageSize =
    kind === "data" ? HISTORY_TABLE_PAGE_SIZE : HISTORY_AVERAGE_PAGE_SIZE;
  const table = UseHistoryPages(
    start,
    end,
    period,
    pageSize,
    // Rata-rata memakai AGGREGATE_FETCH_SIZE (satu baris butuh banyak titik)
    kind === "data" ? HISTORY_TABLE_FETCH_SIZE : undefined,
  );
  const periodOption = HISTORY_PERIOD_OPTIONS.find(
    (item) => item.value === period,
  )!;

  const alertCm = UseThresholdStore((state) => state.alertCm);
  const dangerCm = UseThresholdStore((state) => state.dangerCm);

  // Unduh CSV/PDF: menarik data sesuai filter (bukan hanya halaman yang
  // tampil), lalu dihitung rata-ratanya kalau tab rata-rata. CSV dan PDF memuat
  // seluruh rentang.
  const [downloading, setDownloading] = useState<"csv" | "pdf" | null>(null);
  const [isDownloadFailed, setIsDownloadFailed] = useState(false);
  const [isDownloadEmpty, setIsDownloadEmpty] = useState(false);
  // Popup rentang tanggal unduhan; null = tertutup
  const [dialog, setDialog] = useState<{
    format: "csv" | "pdf";
    from: string | null;
    to: string | null;
  } | null>(null);
  const handleDownload = async (
    format: "csv" | "pdf",
    from: string | null,
    to: string | null,
  ) => {
    const { start, end } = getDateRange(from, to);
    setDialog(null);
    setIsDownloadEmpty(false);
    setDownloading(format);
    setIsDownloadFailed(false);
    try {
      const entries = await Promise.all(
        SENSORS.map(
          async (sensor) =>
            [
              sensor.id,
              await HistoryService.fetchAll(sensor.id, start, end),
            ] as const,
        ),
      );
      const pointsBySensor = Object.fromEntries(entries) as Record<
        SensorId,
        Awaited<ReturnType<typeof HistoryService.fetchAll>>
      >;
      if (entries.every(([, points]) => points.length === 0)) {
        setIsDownloadEmpty(true);
        return;
      }
      const scope = `${from ?? "awal"}_${to ?? "terbaru"}`;
      const filename = `${HISTORY_NODE === "history" ? "riwayat" : "riwayat-simulasi"}-${period}-${scope}.${format}`;

      if (format === "csv") {
        downloadCsv(filename, buildHistoryCsv(pointsBySensor, period));
      } else {
        await downloadHistoryPdf({
          filename,
          title: `${
            kind === "data"
              ? "Riwayat Data Tinggi Muka Air"
              : "Riwayat Rata-rata Tinggi Muka Air"
          }${HISTORY_LABEL}`,
          subtitle:
            kind === "data"
              ? `Pembacaan apa adanya · ${from ?? "awal"} s/d ${to ?? "terbaru"}`
              : `${periodOption.tableDescription} ${from ?? "awal"} s/d ${to ?? "terbaru"}`,
          period,
          pointsBySensor,
          alertCm,
          dangerCm,
        });
      }
    } catch {
      setIsDownloadFailed(true);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <section className={styles.historyTable}>
      <header className={styles.cardHeader}>
        <div className={styles.heading}>
          <h2 className={styles.title}>
            {kind === "data" ? "Tabel Riwayat Data" : "Tabel Riwayat Rata-rata"}
            {HISTORY_LABEL}
          </h2>
          <p className={styles.subtitle}>
            {periodOption.tableDescription} Maksimal {pageSize}{" "}
            baris per halaman.
          </p>
        </div>

        <div className={styles.filters}>
          {kind === "average" && (
            <HistoryFilter
              period={averagePeriod}
              periods={AVERAGE_PERIODS}
              onPeriodChange={setAveragePeriod}
            />
          )}
          {kind === "data" && (
            <HistoryDateRange
              from={from}
              to={to}
              onChange={(nextFrom, nextTo) => {
                setFrom(nextFrom);
                setTo(nextTo);
              }}
            />
          )}
        </div>
      </header>

      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col" className={styles.numberCell}>
                No
              </th>
              <th scope="col">Waktu</th>
              {SENSORS.map((sensor) => (
                <th key={sensor.id} scope="col">
                  {sensor.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.pageRows.map((row, rowIndex) => (
              <tr key={row.time}>
                {/* Nomor berlanjut antar halaman: halaman 2 mulai dari 21 */}
                <td className={styles.numberCell}>
                  {(table.pageNumber - 1) * pageSize +
                    rowIndex +
                    1}
                </td>
                <td className={styles.timeCell}>
                  {formatBucketTime(row.time, period)}
                </td>
                {SENSORS.map((sensor) => {
                  const cell = row.cells[sensor.id];
                  return (
                    <td key={sensor.id}>
                      {cell ? (
                        <div className={styles.cell}>
                          <span className={styles.level}>
                            {cell.average.toFixed(1)} cm
                          </span>
                          {cell.status ? (
                            <StatusChip status={cell.status} />
                          ) : (
                            <span className={styles.range}>
                              min {cell.min.toFixed(1)} – maks{" "}
                              {cell.max.toFixed(1)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className={styles.empty}>—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {table.isLoading && (
          <div className={styles.stateMessage}>
            <LoadingSpinner size={28} />
          </div>
        )}
        {!table.isLoading && table.pageRows.length === 0 && (
          <p className={styles.stateMessage}>
            {table.isFailed
              ? "Riwayat gagal dimuat. Coba ganti filter atau muat ulang halaman."
              : "Belum ada riwayat pada periode ini."}
          </p>
        )}
      </div>

      <footer className={styles.cardFooter}>
        <p className={styles.note}>
          {table.pageRows.length > 0 &&
            `Halaman ${table.pageNumber} · ${table.pageRows.length} baris. `}
          {period !== "raw" &&
            "Rata-rata dihitung dari data yang sudah dimuat. "}
          {table.isFailed &&
            table.pageRows.length > 0 &&
            "Sebagian data gagal dimuat. "}
          {isDownloadFailed && "Data gagal diunduh, coba lagi."}
          {isDownloadEmpty && "Tidak ada data pada rentang tanggal itu."}
        </p>

        <div className={styles.pager}>
          <button
            type="button"
            className={styles.pagerButton}
            disabled={downloading !== null}
            title="Unduh data dalam format CSV"
            onClick={() => setDialog({ format: "csv", from, to })}
          >
            {downloading === "csv" ? "Mengunduh…" : "Unduh CSV"}
          </button>
          <button
            type="button"
            className={styles.pagerButton}
            disabled={downloading !== null}
            title="Unduh laporan PDF (grafik + tabel)"
            onClick={() => setDialog({ format: "pdf", from, to })}
          >
            {downloading === "pdf" ? "Membuat PDF…" : "Unduh PDF"}
          </button>
          {(table.canGoNewer || table.canGoOlder) && (
            <>
              <button
                type="button"
                className={`${styles.pagerButton} ${styles.iconButton}`}
                aria-label="Halaman lebih baru"
                title="Lebih baru"
                disabled={!table.canGoNewer || table.isLoadingMore}
                onClick={table.goNewer}
              >
                <FiChevronLeft aria-hidden />
              </button>
              <button
                type="button"
                className={`${styles.pagerButton} ${styles.iconButton}`}
                aria-label="Halaman lebih lama"
                title="Lebih lama"
                disabled={!table.canGoOlder || table.isLoadingMore}
                onClick={() => void table.goOlder()}
              >
                {table.isLoadingMore ? (
                  <LoadingSpinner size={16} />
                ) : (
                  <FiChevronRight aria-hidden />
                )}
              </button>
            </>
          )}
        </div>
      </footer>

      {dialog && (
        <dialog
          className={styles.downloadDialog}
          ref={(element) => {
            if (element && !element.open) element.showModal();
          }}
          onClose={() => setDialog(null)}
          aria-label="Pilih tanggal unduhan"
        >
          <h3 className={styles.dialogTitle}>
            Unduh {dialog.format.toUpperCase()}
          </h3>
          <HistoryDateRange
            from={dialog.from}
            to={dialog.to}
            onChange={(nextFrom, nextTo) =>
              setDialog({ ...dialog, from: nextFrom, to: nextTo })
            }
          />
          <p className={styles.dialogNote}>
            Kosongkan tanggal untuk mengunduh seluruh riwayat.
          </p>
          <div className={styles.pager}>
            <button
              type="button"
              className={styles.pagerButton}
              onClick={() => setDialog(null)}
            >
              Batal
            </button>
            <button
              type="button"
              className={styles.pagerButton}
              onClick={() =>
                void handleDownload(dialog.format, dialog.from, dialog.to)
              }
            >
              Unduh
            </button>
          </div>
        </dialog>
      )}
    </section>
  );
};

export default DashboardHistoryTable;
