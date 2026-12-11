
import {
    useCallback,
    useEffect,
    useMemo,
    useState,
} from "react";

import {
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    Clock3,
    RefreshCw,
    Search,
    Wallet,
    XCircle,
} from "lucide-react";

import { isTokenExpired } from "../../utils/auth";
import {
    isFrontOfficeProvider,
} from "../../utils/providerAccess";

// ============================================================
// TYPES
// ============================================================

type PaymentChannel = "DANA" | "NOBU_QRIS";

type ChannelFilter = "ALL" | PaymentChannel;

type SettlementStatus =
    | "PENDING"
    | "PROCESSING"
    | "SUBMITTED"
    | "REVIEW"
    | "SUCCESS"
    | "FAILED";

interface SettlementRow {
    id_provider_settlement: number | string;
    id_provider: number | string;

    settlement_reference: string | null;
    payout_reference?: string | null;

    settlement_date: string | null;
    period_start?: string | null;
    period_end?: string | null;

    order_count: number | string;

    gross_amount: number | string;
    platform_fee?: number | string;
    net_amount: number | string;

    status: string;

    name_provider?: string | null;
    bank_name?: string | null;
    account_last_four?: string | null;
}

interface ApiResponse {
    success: boolean;
    message?: string;
    data?: SettlementRow[];
}

interface HistoryItem extends SettlementRow {
    channel: PaymentChannel;
}

interface SettlementHistoryProps {
    providerId: number;
}

// ============================================================
// CONFIG
// ============================================================

const API_BASE_URL = String(
    import.meta.env.VITE_API_URI || ""
).replace(/\/+$/, "");

const PAGE_SIZE = 10;

const REFRESH_INTERVAL = 60_000;

const SETTLEMENT_STATUSES: SettlementStatus[] = [
    "PENDING",
    "PROCESSING",
    "SUBMITTED",
    "REVIEW",
    "SUCCESS",
    "FAILED",
];

// ============================================================
// HELPERS
// ============================================================

const getProviderToken = (): string | null => {
    return (
        sessionStorage.getItem("provider_token") ||
        localStorage.getItem("provider_token")
    );
};

const normalizeStatus = (
    status: string | null | undefined
): string => {
    return String(status ?? "")
        .trim()
        .toUpperCase();
};

const formatMoney = (
    value: number | string | null | undefined
): string => {
    const amount = Number(value);

    if (!Number.isFinite(amount)) {
        return "-";
    }

    return new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
    }).format(amount);
};

const formatDate = (
    value: string | null | undefined
): string => {
    if (!value) {
        return "-";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "-";
    }

    return new Intl.DateTimeFormat("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
    }).format(date);
};

// ============================================================
// STATUS LABEL
// ============================================================

const getStatusLabel = (
    statusValue: string
): string => {
    const status = normalizeStatus(statusValue);

    switch (status) {
        case "PENDING":
            return "Menunggu Proses";

        case "PROCESSING":
            return "Sedang Diproses";

        case "SUBMITTED":
            return "Menunggu Konfirmasi";

        case "REVIEW":
            return "Perlu Pemeriksaan";

        case "SUCCESS":
            return "Berhasil";

        case "FAILED":
            return "Gagal";

        default:
            return status || "Tidak Diketahui";
    }
};

// ============================================================
// STATUS COLORS
// ============================================================

const getStatusStyle = (
    statusValue: string
): string => {
    const status = normalizeStatus(statusValue);

    switch (status) {
        case "PENDING":
            return (
                "border-slate-200 " +
                "bg-slate-100 " +
                "text-slate-700"
            );

        case "PROCESSING":
            return (
                "border-blue-200 " +
                "bg-blue-50 " +
                "text-blue-700"
            );

        case "SUBMITTED":
            return (
                "border-violet-200 " +
                "bg-violet-50 " +
                "text-violet-700"
            );

        case "REVIEW":
            return (
                "border-amber-200 " +
                "bg-amber-50 " +
                "text-amber-700"
            );

        case "SUCCESS":
            return (
                "border-emerald-200 " +
                "bg-emerald-50 " +
                "text-emerald-700"
            );

        case "FAILED":
            return (
                "border-red-200 " +
                "bg-red-50 " +
                "text-red-700"
            );

        default:
            return (
                "border-gray-200 " +
                "bg-gray-50 " +
                "text-gray-600"
            );
    }
};

// ============================================================
// STATUS DESCRIPTION
// ============================================================

const getStatusDescription = (
    statusValue: string
): string => {
    const status = normalizeStatus(statusValue);

    switch (status) {
        case "PENDING":
            return "Settlement sudah dibuat dan menunggu proses transfer.";

        case "PROCESSING":
            return "Settlement sedang diproses oleh sistem.";

        case "SUBMITTED":
            return "Permintaan transfer telah diajukan dan menunggu konfirmasi.";

        case "REVIEW":
            return "Settlement memerlukan pemeriksaan lebih lanjut.";

        case "SUCCESS":
            return "Settlement berhasil dikonfirmasi oleh sistem.";

        case "FAILED":
            return "Transfer settlement dinyatakan gagal.";

        default:
            return "Status settlement belum dikenali.";
    }
};

// ============================================================
// STATUS BADGE
// ============================================================

const SettlementStatusBadge = ({
    status,
}: {
    status: string;
}) => {
    const normalized = normalizeStatus(status);

    return (
        <span
            title={getStatusDescription(normalized)}
            className={`
                inline-flex
                items-center
                justify-center
                whitespace-nowrap
                rounded-full
                border
                px-3
                py-1.5
                text-xs
                font-semibold
                ${getStatusStyle(normalized)}
            `}
        >
            {getStatusLabel(normalized)}
        </span>
    );
};

// ============================================================
// COMPONENT
// ============================================================

const SettlementHistory = ({
    providerId,
}: SettlementHistoryProps) => {
    const [items, setItems] = useState<HistoryItem[]>([]);

    const [loading, setLoading] = useState(false);

    const [refreshKey, setRefreshKey] = useState(0);

    const [errors, setErrors] = useState<string[]>([]);

    const [channelFilter, setChannelFilter] =
        useState<ChannelFilter>("ALL");

    const [statusFilter, setStatusFilter] =
        useState<string>("ALL");

    const [keyword, setKeyword] = useState("");

    const [page, setPage] = useState(1);

    const [updatedAt, setUpdatedAt] =
        useState<Date | null>(null);

    const isFrontOffice = isFrontOfficeProvider();

    // ========================================================
    // FETCH SETTLEMENT DATA
    // ========================================================

    const loadSettlementHistory = useCallback(
        async (signal: AbortSignal) => {
            const token = getProviderToken();

            if (!token || isTokenExpired(token)) {
                throw new Error(
                    "Sesi provider sudah tidak valid. Silakan login kembali."
                );
            }

            if (!API_BASE_URL) {
                throw new Error(
                    "VITE_API_URI belum dikonfigurasi."
                );
            }

            const endpoints: {
                channel: PaymentChannel;
                path: string;
            }[] = [
                    {
                        channel: "DANA",
                        path: "/provider-settlement/get-all",
                    },
                    {
                        channel: "NOBU_QRIS",
                        path: "/nobu-settlement/history",
                    },
                ];

            const results = await Promise.allSettled(
                endpoints.map(
                    async ({ channel, path }) => {
                        const response = await fetch(
                            `${API_BASE_URL}${path}`,
                            {
                                method: "GET",
                                headers: {
                                    Accept: "application/json",
                                    Authorization: `Bearer ${token}`,
                                },
                                cache: "no-store",
                                signal,
                            }
                        );

                        const body =
                            (await response.json()) as ApiResponse;

                        if (
                            !response.ok ||
                            !body.success ||
                            !Array.isArray(body.data)
                        ) {
                            throw new Error(
                                `${channel}: ${body.message ||
                                `HTTP ${response.status}`
                                }`
                            );
                        }

                        return body.data
                            .filter(
                                (record) =>
                                    Number(record.id_provider) ===
                                    providerId
                            )
                            .map(
                                (record): HistoryItem => ({
                                    ...record,
                                    channel,
                                })
                            );
                    }
                )
            );

            if (signal.aborted) {
                return;
            }

            const nextItems: HistoryItem[] = [];
            const nextErrors: string[] = [];

            results.forEach((result, index) => {
                if (result.status === "fulfilled") {
                    nextItems.push(...result.value);
                } else if (!signal.aborted) {
                    const message =
                        result.reason instanceof Error
                            ? result.reason.message
                            : `Gagal mengambil data ${endpoints[index].channel
                            }`;

                    nextErrors.push(message);
                }
            });

            // Sort latest settlement first
            nextItems.sort((a, b) => {
                const dateA = a.settlement_date
                    ? new Date(a.settlement_date).getTime()
                    : 0;

                const dateB = b.settlement_date
                    ? new Date(b.settlement_date).getTime()
                    : 0;

                return (
                    dateB - dateA ||
                    Number(b.id_provider_settlement) -
                    Number(a.id_provider_settlement)
                );
            });

            setItems(nextItems);
            setErrors(nextErrors);
            setUpdatedAt(new Date());
        },
        [providerId]
    );

    // ========================================================
    // LOAD ON MOUNT / REFRESH
    // ========================================================

    useEffect(() => {
        if (
            isFrontOffice ||
            !Number.isSafeInteger(providerId) ||
            providerId <= 0
        ) {
            return;
        }

        const controller = new AbortController();

        setLoading(true);
        setErrors([]);

        void loadSettlementHistory(controller.signal)
            .catch((error: unknown) => {
                if (!controller.signal.aborted) {
                    setItems([]);
                    setErrors([
                        error instanceof Error
                            ? error.message
                            : "Gagal memuat riwayat settlement.",
                    ]);
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            });

        return () => {
            controller.abort();
        };
    }, [
        providerId,
        refreshKey,
        loadSettlementHistory,
        isFrontOffice,
    ]);

    // ========================================================
    // AUTO REFRESH EVERY 60 SECONDS
    // ========================================================

    useEffect(() => {
        if (isFrontOffice) {
            return;
        }

        const timer = window.setInterval(() => {
            setRefreshKey((previous) => previous + 1);
        }, REFRESH_INTERVAL);

        return () => {
            window.clearInterval(timer);
        };
    }, [isFrontOffice]);

    // ========================================================
    // STATUS FILTER OPTIONS
    // ========================================================

    const statuses = useMemo(() => {
        const known = SETTLEMENT_STATUSES;

        const unknown = Array.from(
            new Set(
                items
                    .map((item) =>
                        normalizeStatus(item.status)
                    )
                    .filter(
                        (status) =>
                            status &&
                            !known.some(
                                (knownStatus) =>
                                    knownStatus === status
                            )
                    )
            )
        ).sort();

        return [...known, ...unknown];
    }, [items]);

    // ========================================================
    // FILTER DATA
    // ========================================================

    const filtered = useMemo(() => {
        const search = keyword.trim().toLowerCase();

        return items.filter((item) => {
            if (
                channelFilter !== "ALL" &&
                item.channel !== channelFilter
            ) {
                return false;
            }

            if (
                statusFilter !== "ALL" &&
                normalizeStatus(item.status) !==
                statusFilter
            ) {
                return false;
            }

            if (!search) {
                return true;
            }

            const searchableValues = [
                item.id_provider_settlement,
                item.settlement_reference,
                item.payout_reference,
                item.name_provider,
                item.bank_name,
                item.status,
                getStatusLabel(item.status),
            ];

            return searchableValues.some((value) =>
                String(value ?? "")
                    .toLowerCase()
                    .includes(search)
            );
        });
    }, [
        items,
        channelFilter,
        statusFilter,
        keyword,
    ]);

    // ========================================================
    // SUMMARY
    // ========================================================

    const summary = useMemo(() => {
        const totalBatch = filtered.length;

        const success = filtered.filter(
            (item) =>
                normalizeStatus(item.status) ===
                "SUCCESS"
        ).length;

        const inProgress = filtered.filter(
            (item) =>
                [
                    "PENDING",
                    "PROCESSING",
                    "SUBMITTED",
                ].includes(normalizeStatus(item.status))
        ).length;

        const review = filtered.filter(
            (item) =>
                normalizeStatus(item.status) ===
                "REVIEW"
        ).length;

        const failed = filtered.filter(
            (item) =>
                normalizeStatus(item.status) ===
                "FAILED"
        ).length;

        return {
            totalBatch,
            success,
            inProgress,
            review,
            failed,
        };
    }, [filtered]);

    // ========================================================
    // PAGINATION
    // ========================================================

    const totalPages = Math.max(
        1,
        Math.ceil(filtered.length / PAGE_SIZE)
    );

    const effectivePage = Math.min(
        page,
        totalPages
    );

    const currentPageRows = filtered.slice(
        (effectivePage - 1) * PAGE_SIZE,
        effectivePage * PAGE_SIZE
    );

    // ========================================================
    // REFRESH HANDLER
    // ========================================================

    const handleRefresh = () => {
        if (loading) {
            return;
        }

        setRefreshKey((previous) => previous + 1);
    };

    // ========================================================
    // ACCESS CHECK
    // ========================================================

    if (
        isFrontOffice ||
        !Number.isSafeInteger(providerId) ||
        providerId <= 0
    ) {
        return null;
    }

    // ========================================================
    // RENDER
    // ========================================================

    return (
        <section className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm md:p-6">
            {/* HEADER */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div>
                    <h2 className="text-lg font-bold text-slate-900">
                        Riwayat Settlement
                    </h2>

                    <p className="mt-1 text-xs leading-5 text-slate-500">
                        Pantau status pencairan dana dari
                        transaksi DANA dan Nobu QRIS.
                    </p>

                    {updatedAt && (
                        <p className="mt-2 text-xs text-slate-400">
                            Terakhir diperbarui:{" "}
                            {formatDate(
                                updatedAt.toISOString()
                            )}
                        </p>
                    )}
                </div>

                <button
                    type="button"
                    disabled={loading}
                    onClick={handleRefresh}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <RefreshCw
                        size={16}
                        className={
                            loading ? "animate-spin" : ""
                        }
                    />
                    {loading
                        ? "Memuat..."
                        : "Refresh Riwayat"}
                </button>
            </div>

            {/* ERRORS */}
            {errors.length > 0 && (
                <div
                    role="alert"
                    className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"
                >
                    <div className="flex items-center gap-2 text-sm font-bold text-amber-800">
                        <AlertCircle size={18} />
                        Informasi Pengambilan Data
                    </div>

                    {errors.map((message, index) => (
                        <p
                            key={index}
                            className="mt-2 wrap-break-word text-xs leading-5 text-amber-700"
                        >
                            {message}
                        </p>
                    ))}
                </div>
            )}

            {/* SUMMARY */}
            <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
                <div className="rounded-xl bg-slate-50 p-4">
                    <div className="flex items-center gap-2 text-slate-500">
                        <Wallet size={16} />
                        <p className="text-xs font-semibold">
                            Total Batch
                        </p>
                    </div>

                    <p className="mt-3 text-2xl font-bold text-slate-900">
                        {summary.totalBatch}
                    </p>
                </div>

                <div className="rounded-xl bg-emerald-50 p-4">
                    <div className="flex items-center gap-2 text-emerald-700">
                        <CheckCircle2 size={16} />
                        <p className="text-xs font-semibold">
                            Berhasil
                        </p>
                    </div>

                    <p className="mt-3 text-2xl font-bold text-emerald-800">
                        {summary.success}
                    </p>
                </div>

                <div className="rounded-xl bg-blue-50 p-4">
                    <div className="flex items-center gap-2 text-blue-700">
                        <Clock3 size={16} />
                        <p className="text-xs font-semibold">
                            Dalam Proses
                        </p>
                    </div>

                    <p className="mt-3 text-2xl font-bold text-blue-800">
                        {summary.inProgress}
                    </p>
                </div>

                <div className="rounded-xl bg-amber-50 p-4">
                    <div className="flex items-center gap-2 text-amber-700">
                        <AlertTriangle size={16} />
                        <p className="text-xs font-semibold">
                            Review
                        </p>
                    </div>

                    <p className="mt-3 text-2xl font-bold text-amber-800">
                        {summary.review}
                    </p>
                </div>

                <div className="rounded-xl bg-red-50 p-4">
                    <div className="flex items-center gap-2 text-red-700">
                        <XCircle size={16} />
                        <p className="text-xs font-semibold">
                            Gagal
                        </p>
                    </div>

                    <p className="mt-3 text-2xl font-bold text-red-800">
                        {summary.failed}
                    </p>
                </div>
            </div>

            {/* FILTERS */}
            <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-[1fr_180px_200px]">
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
                    <Search
                        size={17}
                        className="shrink-0 text-slate-400"
                    />

                    <input
                        type="search"
                        value={keyword}
                        onChange={(event) => {
                            setKeyword(event.target.value);
                            setPage(1);
                        }}
                        className="h-11 w-full min-w-0 bg-transparent text-sm outline-none"
                        placeholder="Cari ID atau referensi settlement"
                    />
                </label>

                <select
                    value={channelFilter}
                    onChange={(event) => {
                        setChannelFilter(
                            event.target.value as ChannelFilter
                        );
                        setPage(1);
                    }}
                    className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-400"
                >
                    <option value="ALL">
                        Semua Metode
                    </option>
                    <option value="DANA">
                        DANA
                    </option>
                    <option value="NOBU_QRIS">
                        Nobu QRIS
                    </option>
                </select>

                <select
                    value={statusFilter}
                    onChange={(event) => {
                        setStatusFilter(
                            event.target.value
                        );
                        setPage(1);
                    }}
                    className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-400"
                >
                    <option value="ALL">
                        Semua Status
                    </option>

                    {statuses.map((status) => (
                        <option
                            key={status}
                            value={status}
                        >
                            {getStatusLabel(status)}
                        </option>
                    ))}
                </select>
            </div>

            {/* TABLE */}
            <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-237.5 text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-semibold text-slate-500">
                        <tr>
                            <th className="px-4 py-4">
                                Settlement
                            </th>

                            <th className="px-4 py-4">
                                Metode
                            </th>

                            <th className="px-4 py-4">
                                Tanggal
                            </th>

                            <th className="px-4 py-4 text-center">
                                Total Order
                            </th>

                            <th className="px-4 py-4 text-right">
                                Nominal Bersih
                            </th>

                            <th className="px-4 py-4 text-center">
                                Status
                            </th>
                        </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                        {currentPageRows.map((item) => (
                            <tr
                                key={`${item.channel}-${item.id_provider_settlement}`}
                                className="transition hover:bg-slate-50"
                            >
                                {/* REFERENCE */}
                                <td className="px-4 py-4">
                                    <p className="font-bold text-slate-800">
                                        #{item.id_provider_settlement}
                                    </p>

                                    <p className="mt-1 max-w-57.5 break-all text-xs leading-5 text-slate-400">
                                        {item.settlement_reference ||
                                            "-"}
                                    </p>
                                </td>

                                {/* CHANNEL */}
                                <td className="px-4 py-4">
                                    <span
                                        className={`inline-flex rounded-lg px-3 py-1.5 text-xs font-bold ${item.channel === "DANA"
                                            ? "bg-blue-50 text-blue-700"
                                            : "bg-indigo-50 text-indigo-700"
                                            }`}
                                    >
                                        {item.channel === "DANA"
                                            ? "DANA"
                                            : "Nobu QRIS"}
                                    </span>
                                </td>

                                {/* DATE */}
                                <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                                    {formatDate(
                                        item.settlement_date
                                    )}
                                </td>

                                {/* ORDER COUNT */}
                                <td className="px-4 py-4 text-center font-semibold text-slate-700">
                                    {item.order_count}
                                </td>

                                {/* AMOUNT */}
                                <td className="whitespace-nowrap px-4 py-4 text-right font-bold text-slate-900">
                                    {formatMoney(
                                        item.net_amount
                                    )}
                                </td>

                                {/* STATUS */}
                                <td className="px-4 py-4 text-center">
                                    <SettlementStatusBadge
                                        status={item.status}
                                    />
                                </td>
                            </tr>
                        ))}

                        {loading &&
                            currentPageRows.length === 0 && (
                                <tr>
                                    <td
                                        colSpan={6}
                                        className="px-4 py-12 text-center text-sm text-slate-500"
                                    >
                                        <div className="flex items-center justify-center gap-3">
                                            <RefreshCw
                                                size={18}
                                                className="animate-spin text-blue-600"
                                            />
                                            Memuat riwayat settlement...
                                        </div>
                                    </td>
                                </tr>
                            )}

                        {!loading &&
                            currentPageRows.length === 0 && (
                                <tr>
                                    <td
                                        colSpan={6}
                                        className="px-4 py-12 text-center text-sm text-slate-500"
                                    >
                                        Belum ada data settlement
                                        yang sesuai dengan filter.
                                    </td>
                                </tr>
                            )}
                    </tbody>
                </table>
            </div>

            {/* PAGINATION */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                    Menampilkan{" "}
                    <span className="font-semibold">
                        {currentPageRows.length}
                    </span>{" "}
                    dari{" "}
                    <span className="font-semibold">
                        {filtered.length}
                    </span>{" "}
                    batch settlement
                </p>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        disabled={effectivePage <= 1}
                        onClick={() =>
                            setPage((previous) =>
                                Math.max(1, previous - 1)
                            )
                        }
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        Sebelumnya
                    </button>

                    <span className="px-2 text-xs font-medium text-slate-600">
                        {effectivePage} / {totalPages}
                    </span>

                    <button
                        type="button"
                        disabled={effectivePage >= totalPages}
                        onClick={() =>
                            setPage((previous) =>
                                Math.min(
                                    totalPages,
                                    previous + 1
                                )
                            )
                        }
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        Berikutnya
                    </button>
                </div>
            </div>

            {/* STATUS INFORMATION */}
            <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-blue-900">
                    <AlertCircle size={17} />
                    Informasi Status Settlement
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {SETTLEMENT_STATUSES.map((status) => (
                        <div
                            key={status}
                            className="rounded-xl border border-blue-100 bg-white p-3"
                        >
                            <SettlementStatusBadge
                                status={status}
                            />

                            <p className="mt-3 text-xs leading-5 text-slate-500">
                                {getStatusDescription(
                                    status
                                )}
                            </p>
                        </div>
                    ))}
                </div>
            </div>

            {/* FOOTER NOTE */}
            <p className="mt-5 flex items-start gap-2 text-xs leading-5 text-slate-500">
                <Wallet
                    size={15}
                    className="mt-0.5 shrink-0"
                />

                Status settlement berasal dari backend.
                Status Redemption FINISHED tidak otomatis
                berarti settlement sudah berhasil dicairkan.
            </p>
        </section>
    );
};

export default SettlementHistory;
