import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  Grid,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import {
  Add,
  CalendarToday,
  Close,
  Delete,
  DirectionsBike,
  ExpandLess,
  ExpandMore,
  History,
  Payments,
  Refresh,
  Search,
  TwoWheeler,
  Visibility,
  WarningAmber,
} from "@mui/icons-material";

const KM_RATE = 2;
const PAYMENT_MODES = ["Cash", "UPI", "Bank Transfer", "Cheque", "Other"];

const getTodayIstKey = () => {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return istNow.toISOString().slice(0, 10);
};

const getMonthStartIstKey = () => `${getTodayIstKey().slice(0, 7)}-01`;

const formatDateKeyLabel = (dateKey) => {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || "-";
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const formatPaidAt = (value) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatPersonName = (person) => {
  if (!person) return "Unknown";
  if (person.fullName) return person.fullName;
  const combined = `${person.firstName || ""} ${person.lastName || ""}`.trim();
  if (combined) return combined;
  return person.name || person.email?.split("@")[0] || "Unknown";
};

const getInitials = (name) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const formatRupees = (val) => {
  const num = Number(val || 0);
  return num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
};

/**
 * KM Expense / Salary Payout & History workspace inside Team -> Expense.
 * Calculates settled periods strictly from Full KM * Rs 2/KM and blocks overlapping dates.
 */
const KmPayoutSection = ({
  safeFetchAPI,
  showSnackbar,
  canManagePayouts = false,
  canDelete = false,
  isDark = false,
  isMobile = false,
  openPayModalSignal = 0,
}) => {
  const [payouts, setPayouts] = useState([]);
  const [summary, setSummary] = useState({
    totalPayouts: 0,
    totalPaidAmount: 0,
    totalFullKmSettled: 0,
    ratePerKm: KM_RATE,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 15,
    total: 0,
    totalPages: 1,
  });
  const [loadingList, setLoadingList] = useState(false);

  const [employees, setEmployees] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedFilterUser, setSelectedFilterUser] = useState("all");

  // Create Payout Dialog state
  const [openCreateDialog, setOpenCreateDialog] = useState(false);
  const [form, setForm] = useState({
    userId: "",
    fromDate: getMonthStartIstKey(),
    toDate: getTodayIstKey(),
    paymentMode: "Cash",
    paymentReference: "",
    notes: "",
  });
  const [userLastInfo, setUserLastInfo] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [showBreakdownInModal, setShowBreakdownInModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Detail & Delete dialogs
  const [detailPayout, setDetailPayout] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const surfaceBg = isDark ? "#0e1424" : "#ffffff";
  const subtleBg = isDark ? "rgba(255,255,255,0.04)" : "#f8fafc";
  const borderColor = isDark ? "rgba(255, 255, 255, 0.08)" : "#e2e8f0";
  const textPrimary = isDark ? "#f1f5f9" : "#0f172a";
  const textSecondary = isDark ? "#94a3b8" : "#64748b";

  const showSnackbarRef = useRef(showSnackbar);
  useEffect(() => {
    showSnackbarRef.current = showSnackbar;
  }, [showSnackbar]);

  // Debounce search text
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPagination((prev) => ({ ...prev, page: 1 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch scoped employee list for managers/admins
  const fetchEmployees = useCallback(async () => {
    if (!canManagePayouts) return;
    setLoadingEmployees(true);
    try {
      const res = await safeFetchAPI("/user/getAllUsers?page=1&limit=300");
      let list =
        res?.result?.users ||
        res?.data?.users ||
        res?.users ||
        [];

      if ((!Array.isArray(list) || list.length === 0) && res?.success) {
        const fallback = await safeFetchAPI("/user/getManagerUnderUserList?limit=300");
        list =
          fallback?.result?.users ||
          fallback?.data?.users ||
          fallback?.users ||
          [];
      }

      if (Array.isArray(list)) {
        const sorted = [...list].sort((a, b) =>
          formatPersonName(a).localeCompare(formatPersonName(b))
        );
        setEmployees(sorted);
      }
    } catch (err) {
      console.error("Failed loading employees for KM payouts:", err);
    } finally {
      setLoadingEmployees(false);
    }
  }, [canManagePayouts, safeFetchAPI]);

  useEffect(() => {
    fetchEmployees();
  }, [fetchEmployees]);

  // Fetch KM Payout history
  const fetchPayouts = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        page: String(pagination.page),
        limit: String(pagination.limit),
      });
      if (selectedFilterUser && selectedFilterUser !== "all") {
        params.set("userId", selectedFilterUser);
      }
      if (debouncedSearch) {
        params.set("search", debouncedSearch);
      }

      const res = await safeFetchAPI(`/expense/km-payouts?${params.toString()}`);
      if (res?.success) {
        const payload = res.result || res.data || {};
        setPayouts(payload.payouts || []);
        if (payload.pagination) {
          setPagination((prev) => ({
            ...prev,
            total: payload.pagination.total || 0,
            totalPages: payload.pagination.totalPages || 1,
          }));
        }
        if (payload.summary) {
          setSummary(payload.summary);
        }
      } else if (res?.error) {
        showSnackbarRef.current?.(res.error, "error");
      }
    } catch (err) {
      showSnackbarRef.current?.("Failed to load KM payout history", "error");
    } finally {
      setLoadingList(false);
    }
  }, [
    pagination.page,
    pagination.limit,
    selectedFilterUser,
    debouncedSearch,
    safeFetchAPI,
  ]);

  useEffect(() => {
    fetchPayouts();
  }, [fetchPayouts]);

  // Open modal helper
  const handleOpenCreateModal = useCallback((preselectUserId = "") => {
    const initialUserId =
      preselectUserId ||
      (selectedFilterUser !== "all" ? selectedFilterUser : "");
    setForm({
      userId: initialUserId,
      fromDate: getMonthStartIstKey(),
      toDate: getTodayIstKey(),
      paymentMode: "Cash",
      paymentReference: "",
      notes: "",
    });
    setUserLastInfo(null);
    setPreview(null);
    setPreviewError("");
    setShowBreakdownInModal(false);
    setOpenCreateDialog(true);
  }, [selectedFilterUser]);

  // Triggered when parent Expense header "Pay KM Expense" button is clicked
  useEffect(() => {
    if (openPayModalSignal > 0 && canManagePayouts) {
      handleOpenCreateModal();
    }
  }, [openPayModalSignal, canManagePayouts, handleOpenCreateModal]);

  // When an employee is chosen inside the modal, fetch their latest payout and suggest next unpaid day
  const handleSelectModalEmployee = async (nextUserId) => {
    setForm((prev) => ({ ...prev, userId: nextUserId }));
    setPreview(null);
    setPreviewError("");
    setUserLastInfo(null);

    if (!nextUserId) return;

    const res = await safeFetchAPI(`/expense/km-payouts?userId=${nextUserId}&limit=1`);
    if (res?.success) {
      const payload = res.result || res.data || {};
      const lastPayout = (payload.payouts || [])[0] || null;
      const suggested = payload.summary?.suggestedFromDate || null;
      setUserLastInfo({ lastPayout, suggestedFromDate: suggested });

      if (suggested) {
        const todayKey = getTodayIstKey();
        setForm((prev) => ({
          ...prev,
          userId: nextUserId,
          fromDate: suggested,
          toDate: todayKey >= suggested ? todayKey : suggested,
        }));
      }
    }
  };

  // Live KM & overlap preview inside modal
  const runPreview = useCallback(async () => {
    if (!openCreateDialog || !form.userId || !form.fromDate || !form.toDate) {
      setPreview(null);
      setPreviewError("");
      return;
    }
    if (form.fromDate > form.toDate) {
      setPreview(null);
      setPreviewError("From date cannot be after To date.");
      return;
    }

    setLoadingPreview(true);
    setPreviewError("");
    try {
      const params = new URLSearchParams({
        userId: form.userId,
        fromDate: form.fromDate,
        toDate: form.toDate,
      });
      const res = await safeFetchAPI(
        `/expense/km-payouts/preview?${params.toString()}`
      );
      if (res?.success) {
        setPreview(res.result || res.data || null);
      } else {
        setPreview(null);
        setPreviewError(res?.error || "Unable to calculate KM preview");
      }
    } catch (err) {
      setPreview(null);
      setPreviewError("Unable to calculate KM preview");
    } finally {
      setLoadingPreview(false);
    }
  }, [openCreateDialog, form.userId, form.fromDate, form.toDate, safeFetchAPI]);

  useEffect(() => {
    if (!openCreateDialog || !form.userId || !form.fromDate || !form.toDate) {
      return;
    }
    const timer = setTimeout(() => {
      runPreview();
    }, 250);
    return () => clearTimeout(timer);
  }, [openCreateDialog, form.userId, form.fromDate, form.toDate, runPreview]);

  const handleApplySuggestedDate = (suggestedDate) => {
    if (!suggestedDate) return;
    const todayKey = getTodayIstKey();
    setForm((prev) => ({
      ...prev,
      fromDate: suggestedDate,
      toDate: prev.toDate >= suggestedDate ? prev.toDate : (todayKey >= suggestedDate ? todayKey : suggestedDate),
    }));
  };

  const handleSubmitPayout = async () => {
    if (!preview || preview.hasOverlap || preview.totalFullKm <= 0) return;

    setSubmitting(true);
    try {
      const res = await safeFetchAPI("/expense/km-payouts", {
        method: "POST",
        body: JSON.stringify({
          userId: form.userId,
          fromDate: form.fromDate,
          toDate: form.toDate,
          paymentMode: form.paymentMode,
          paymentReference: form.paymentReference.trim(),
          notes: form.notes.trim(),
        }),
      });

      if (res?.success) {
        showSnackbar?.(
          `Paid ₹${formatRupees(preview.totalAmount)} for ${preview.totalFullKm.toFixed(2)} KM (${preview.fromDate} to ${preview.toDate})`,
          "success"
        );
        setOpenCreateDialog(false);
        fetchPayouts();
      } else {
        showSnackbar?.(res?.error || "Failed to record KM payout", "error");
        runPreview();
      }
    } catch (err) {
      showSnackbar?.("Failed to record KM payout", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?._id) return;
    setDeleting(true);
    try {
      const res = await safeFetchAPI(`/expense/km-payouts/${deleteTarget._id}`, {
        method: "DELETE",
      });
      if (res?.success) {
        showSnackbar?.("KM payout entry deleted", "success");
        setDeleteTarget(null);
        fetchPayouts();
      } else {
        showSnackbar?.(res?.error || "Failed to delete KM payout", "error");
      }
    } catch (err) {
      showSnackbar?.("Failed to delete KM payout", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Box>
      {/* Summary KPI Cards */}
      <Grid container spacing={2} sx={{ mb: 2.5 }}>
        <Grid item xs={12} sm={4}>
          <Paper
            elevation={0}
            sx={{
              p: 2.25,
              borderRadius: "14px",
              bgcolor: surfaceBg,
              border: `1px solid ${borderColor}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Box>
              <Typography variant="caption" sx={{ color: textSecondary, fontWeight: 600 }}>
                SETTLED KM PAYOUTS
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 800, color: textPrimary, mt: 0.5 }}>
                {summary.totalPayouts || 0}
              </Typography>
              <Typography variant="caption" sx={{ color: textSecondary }}>
                Completed salary cycles
              </Typography>
            </Box>
            <Box
              sx={{
                width: 44,
                height: 44,
                borderRadius: "12px",
                bgcolor: isDark ? "rgba(59, 130, 246, 0.16)" : "#eff6ff",
                color: isDark ? "#60a5fa" : "#2563eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <History />
            </Box>
          </Paper>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Paper
            elevation={0}
            sx={{
              p: 2.25,
              borderRadius: "14px",
              bgcolor: surfaceBg,
              border: `1px solid ${borderColor}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Box>
              <Typography variant="caption" sx={{ color: textSecondary, fontWeight: 600 }}>
                TOTAL FULL KM PAID
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 800, color: isDark ? "#60a5fa" : "#2563eb", mt: 0.5 }}>
                {Number(summary.totalFullKmSettled || 0).toFixed(2)} KM
              </Typography>
              <Typography variant="caption" sx={{ color: textSecondary }}>
                Fixed rate @ ₹{KM_RATE}/KM
              </Typography>
            </Box>
            <Box
              sx={{
                width: 44,
                height: 44,
                borderRadius: "12px",
                bgcolor: isDark ? "rgba(14, 165, 233, 0.16)" : "#e0f2fe",
                color: isDark ? "#38bdf8" : "#0284c7",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <TwoWheeler />
            </Box>
          </Paper>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Paper
            elevation={0}
            sx={{
              p: 2.25,
              borderRadius: "14px",
              bgcolor: surfaceBg,
              border: `1px solid ${borderColor}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Box>
              <Typography variant="caption" sx={{ color: textSecondary, fontWeight: 600 }}>
                TOTAL KM SALARY GIVEN
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 800, color: isDark ? "#34d399" : "#059669", mt: 0.5 }}>
                ₹{formatRupees(summary.totalPaidAmount || 0)}
              </Typography>
              <Typography variant="caption" sx={{ color: textSecondary }}>
                Full KM × ₹{KM_RATE} formula
              </Typography>
            </Box>
            <Box
              sx={{
                width: 44,
                height: 44,
                borderRadius: "12px",
                bgcolor: isDark ? "rgba(16, 185, 129, 0.16)" : "#d1fae5",
                color: isDark ? "#34d399" : "#059669",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Payments />
            </Box>
          </Paper>
        </Grid>
      </Grid>

      {/* Filters & Action Bar */}
      <Paper
        elevation={0}
        sx={{
          p: 2,
          mb: 2.5,
          borderRadius: "14px",
          bgcolor: surfaceBg,
          border: `1px solid ${borderColor}`,
        }}
      >
        <Stack
          direction={{ xs: "column", md: "row" }}
          spacing={1.5}
          alignItems={{ xs: "stretch", md: "center" }}
          justifyContent="space-between"
        >
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ flex: 1 }}>
            <TextField
              size="small"
              placeholder="Search employee, date (YYYY-MM-DD), reference..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              sx={{ minWidth: { sm: 260 }, flex: 1 }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Search fontSize="small" sx={{ color: textSecondary }} />
                  </InputAdornment>
                ),
                endAdornment: searchInput ? (
                  <InputAdornment position="end">
                    <IconButton size="small" onClick={() => setSearchInput("")}>
                      <Close fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              }}
            />

            {canManagePayouts && (
              <FormControl size="small" sx={{ minWidth: 220 }}>
                <InputLabel>Filter Employee</InputLabel>
                <Select
                  label="Filter Employee"
                  value={selectedFilterUser}
                  onChange={(e) => {
                    setSelectedFilterUser(e.target.value);
                    setPagination((prev) => ({ ...prev, page: 1 }));
                  }}
                >
                  <MenuItem value="all">All Employees</MenuItem>
                  {employees.map((emp) => (
                    <MenuItem key={emp._id} value={emp._id}>
                      {formatPersonName(emp)} ({emp.role || "TEAM"})
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
          </Stack>

          <Stack direction="row" spacing={1.5} justifyContent="flex-end">
            <Button
              variant="outlined"
              startIcon={<Refresh />}
              onClick={fetchPayouts}
              disabled={loadingList}
              sx={{
                borderRadius: "10px",
                textTransform: "none",
                borderColor,
                color: textPrimary,
              }}
            >
              Refresh
            </Button>
            {canManagePayouts && (
              <Button
                variant="contained"
                startIcon={<Add />}
                onClick={() => handleOpenCreateModal()}
                sx={{
                  borderRadius: "10px",
                  textTransform: "none",
                  fontWeight: 700,
                  bgcolor: "#2563eb",
                  color: "#ffffff",
                  "&:hover": { bgcolor: "#1d4ed8" },
                }}
              >
                Give KM Payment
              </Button>
            )}
          </Stack>
        </Stack>
      </Paper>

      {/* History Table / Cards */}
      {loadingList ? (
        <Paper
          elevation={0}
          sx={{
            p: 6,
            borderRadius: "14px",
            bgcolor: surfaceBg,
            border: `1px solid ${borderColor}`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 1.5,
          }}
        >
          <CircularProgress size={32} />
          <Typography variant="body2" sx={{ color: textSecondary }}>
            Loading KM salary payout history...
          </Typography>
        </Paper>
      ) : payouts.length === 0 ? (
        <Paper
          elevation={0}
          sx={{
            p: 6,
            borderRadius: "14px",
            bgcolor: surfaceBg,
            border: `1px solid ${borderColor}`,
            textAlign: "center",
          }}
        >
          <DirectionsBike sx={{ fontSize: 48, color: textSecondary, opacity: 0.6, mb: 1 }} />
          <Typography variant="h6" sx={{ fontWeight: 700, color: textPrimary }}>
            No KM Salary Payouts Found
          </Typography>
          <Typography variant="body2" sx={{ color: textSecondary, mt: 0.5, mb: 2.5 }}>
            Pay travel KM expenses (Full KM × ₹{KM_RATE}/KM) for any non-overlapping date period and track complete history here.
          </Typography>
          {canManagePayouts && (
            <Button
              variant="contained"
              startIcon={<Add />}
              onClick={() => handleOpenCreateModal()}
              sx={{
                borderRadius: "10px",
                textTransform: "none",
                fontWeight: 700,
                bgcolor: "#2563eb",
                "&:hover": { bgcolor: "#1d4ed8" },
              }}
            >
              Give First KM Payment
            </Button>
          )}
        </Paper>
      ) : isMobile ? (
        <Stack spacing={1.5}>
          {payouts.map((item) => {
            const empName = formatPersonName(item.user);
            const paidByName = formatPersonName(item.paidBy);
            return (
              <Card
                key={item._id}
                elevation={0}
                sx={{
                  borderRadius: "14px",
                  bgcolor: surfaceBg,
                  border: `1px solid ${borderColor}`,
                }}
              >
                <CardContent sx={{ p: 2 }}>
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1.25 }}>
                    <Stack direction="row" spacing={1.25} alignItems="center">
                      <Avatar sx={{ bgcolor: "#2563eb", width: 36, height: 36, fontSize: "0.85rem" }}>
                        {getInitials(empName)}
                      </Avatar>
                      <Box>
                        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: textPrimary }}>
                          {empName}
                        </Typography>
                        <Typography variant="caption" sx={{ color: textSecondary }}>
                          {item.user?.role || "TEAM"} {item.user?.employeeId ? `• ${item.user.employeeId}` : ""}
                        </Typography>
                      </Box>
                    </Stack>
                    <Chip
                      label={`₹${formatRupees(item.totalAmount)}`}
                      size="small"
                      sx={{
                        fontWeight: 800,
                        bgcolor: isDark ? "rgba(16, 185, 129, 0.18)" : "#d1fae5",
                        color: isDark ? "#34d399" : "#047857",
                      }}
                    />
                  </Stack>

                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <CalendarToday sx={{ fontSize: 14, color: textSecondary }} />
                    <Typography variant="body2" sx={{ fontWeight: 600, color: textPrimary }}>
                      {formatDateKeyLabel(item.fromDateKey)} → {formatDateKeyLabel(item.toDateKey)}
                    </Typography>
                  </Stack>

                  <Typography variant="caption" sx={{ color: textSecondary, display: "block", mb: 1 }}>
                    {Number(item.totalFullKm || 0).toFixed(2)} KM × ₹{item.ratePerKm || KM_RATE}/KM •{" "}
                    {item.presentDays || 0}/{item.daysCount || 0} active days • {item.paymentMode}
                    {item.paymentReference ? ` (${item.paymentReference})` : ""}
                  </Typography>

                  <Divider sx={{ my: 1, borderColor }} />

                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="caption" sx={{ color: textSecondary }}>
                      Paid by {paidByName} • {formatPaidAt(item.paidAt)}
                    </Typography>
                    <Stack direction="row" spacing={0.5}>
                      <IconButton size="small" onClick={() => setDetailPayout(item)}>
                        <Visibility fontSize="small" />
                      </IconButton>
                      {canDelete && (
                        <IconButton size="small" color="error" onClick={() => setDeleteTarget(item)}>
                          <Delete fontSize="small" />
                        </IconButton>
                      )}
                    </Stack>
                  </Stack>
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      ) : (
        <TableContainer
          component={Paper}
          elevation={0}
          sx={{
            borderRadius: "14px",
            bgcolor: surfaceBg,
            border: `1px solid ${borderColor}`,
          }}
        >
          <Table size="medium">
            <TableHead>
              <TableRow sx={{ bgcolor: subtleBg }}>
                <TableCell sx={{ fontWeight: 700, color: textSecondary }}>Employee</TableCell>
                <TableCell sx={{ fontWeight: 700, color: textSecondary }}>Paid Date Period</TableCell>
                <TableCell sx={{ fontWeight: 700, color: textSecondary }} align="right">
                  Full KM
                </TableCell>
                <TableCell sx={{ fontWeight: 700, color: textSecondary }} align="right">
                  Paid Amount (₹{KM_RATE}/KM)
                </TableCell>
                <TableCell sx={{ fontWeight: 700, color: textSecondary }}>Payment Info</TableCell>
                <TableCell sx={{ fontWeight: 700, color: textSecondary }}>Paid By & Date</TableCell>
                <TableCell sx={{ fontWeight: 700, color: textSecondary }} align="center">
                  Actions
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {payouts.map((item) => {
                const empName = formatPersonName(item.user);
                const paidByName = formatPersonName(item.paidBy);
                return (
                  <TableRow
                    key={item._id}
                    hover
                    sx={{
                      "& td": { borderColor },
                    }}
                  >
                    <TableCell>
                      <Stack direction="row" spacing={1.25} alignItems="center">
                        <Avatar sx={{ bgcolor: "#2563eb", width: 34, height: 34, fontSize: "0.8rem" }}>
                          {getInitials(empName)}
                        </Avatar>
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 700, color: textPrimary }}>
                            {empName}
                          </Typography>
                          <Typography variant="caption" sx={{ color: textSecondary }}>
                            {item.user?.role || "TEAM"}
                            {item.user?.employeeId ? ` • ${item.user.employeeId}` : ""}
                          </Typography>
                        </Box>
                      </Stack>
                    </TableCell>

                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600, color: textPrimary }}>
                        {formatDateKeyLabel(item.fromDateKey)} → {formatDateKeyLabel(item.toDateKey)}
                      </Typography>
                      <Typography variant="caption" sx={{ color: textSecondary }}>
                        {item.daysCount} days ({item.presentDays} active)
                      </Typography>
                    </TableCell>

                    <TableCell align="right">
                      <Typography variant="body2" sx={{ fontWeight: 700, color: isDark ? "#60a5fa" : "#2563eb" }}>
                        {Number(item.totalFullKm || 0).toFixed(2)} KM
                      </Typography>
                    </TableCell>

                    <TableCell align="right">
                      <Chip
                        label={`₹${formatRupees(item.totalAmount)}`}
                        size="small"
                        sx={{
                          fontWeight: 800,
                          bgcolor: isDark ? "rgba(16, 185, 129, 0.16)" : "#d1fae5",
                          color: isDark ? "#34d399" : "#047857",
                        }}
                      />
                    </TableCell>

                    <TableCell>
                      <Chip label={item.paymentMode || "Cash"} size="small" variant="outlined" sx={{ mr: 0.75 }} />
                      {item.paymentReference && (
                        <Typography variant="caption" sx={{ color: textSecondary, display: "block", mt: 0.5 }}>
                          Ref: {item.paymentReference}
                        </Typography>
                      )}
                      {item.notes && (
                        <Typography
                          variant="caption"
                          sx={{
                            color: textSecondary,
                            display: "block",
                            maxWidth: 200,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {item.notes}
                        </Typography>
                      )}
                    </TableCell>

                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600, color: textPrimary }}>
                        {paidByName}
                      </Typography>
                      <Typography variant="caption" sx={{ color: textSecondary }}>
                        {formatPaidAt(item.paidAt)}
                      </Typography>
                    </TableCell>

                    <TableCell align="center">
                      <Tooltip title="View daily KM breakdown">
                        <IconButton size="small" onClick={() => setDetailPayout(item)}>
                          <Visibility fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {canDelete && (
                        <Tooltip title="Delete payout record">
                          <IconButton size="small" color="error" onClick={() => setDeleteTarget(item)}>
                            <Delete fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <Box sx={{ display: "flex", justifyContent: "center", mt: 2.5 }}>
          <Pagination
            count={pagination.totalPages}
            page={pagination.page}
            onChange={(_, nextPage) =>
              setPagination((prev) => ({ ...prev, page: nextPage }))
            }
            color="primary"
          />
        </Box>
      )}

      {/* Give KM Payment Modal */}
      <Dialog
        open={openCreateDialog}
        onClose={() => !submitting && setOpenCreateDialog(false)}
        maxWidth="md"
        fullWidth
        PaperProps={{
          sx: {
            borderRadius: "16px",
            bgcolor: surfaceBg,
            backgroundImage: "none",
          },
        }}
      >
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", pb: 1.5 }}>
          <Stack direction="row" spacing={1.25} alignItems="center">
            <TwoWheeler sx={{ color: "#2563eb" }} />
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 800, color: textPrimary }}>
                Give KM Expense / Salary Payment
              </Typography>
              <Typography variant="caption" sx={{ color: textSecondary }}>
                Automatic Full KM × ₹{KM_RATE}/KM calculation • Overlapping paid dates blocked automatically
              </Typography>
            </Box>
          </Stack>
          <IconButton onClick={() => !submitting && setOpenCreateDialog(false)} size="small">
            <Close />
          </IconButton>
        </DialogTitle>

        <Divider sx={{ borderColor }} />

        <DialogContent sx={{ pt: 2.5 }}>
          <Grid container spacing={2}>
            <Grid item xs={12}>
              <FormControl fullWidth size="small" required>
                <InputLabel>Select Employee</InputLabel>
                <Select
                  label="Select Employee"
                  value={form.userId}
                  disabled={loadingEmployees || submitting}
                  onChange={(e) => handleSelectModalEmployee(e.target.value)}
                >
                  {employees.map((emp) => (
                    <MenuItem key={emp._id} value={emp._id}>
                      {formatPersonName(emp)} — {emp.role || "TEAM"}
                      {emp.employeeId ? ` (${emp.employeeId})` : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>

            {userLastInfo?.lastPayout && (
              <Grid item xs={12}>
                <Alert
                  severity="info"
                  sx={{ borderRadius: "10px" }}
                  action={
                    userLastInfo.suggestedFromDate &&
                    form.fromDate !== userLastInfo.suggestedFromDate ? (
                      <Button
                        size="small"
                        color="inherit"
                        onClick={() => handleApplySuggestedDate(userLastInfo.suggestedFromDate)}
                      >
                        Use {formatDateKeyLabel(userLastInfo.suggestedFromDate)}
                      </Button>
                    ) : null
                  }
                >
                  Last paid period:{" "}
                  <strong>
                    {formatDateKeyLabel(userLastInfo.lastPayout.fromDateKey)} →{" "}
                    {formatDateKeyLabel(userLastInfo.lastPayout.toDateKey)}
                  </strong>{" "}
                  (₹{formatRupees(userLastInfo.lastPayout.totalAmount)}). Next unpaid day starts{" "}
                  <strong>{formatDateKeyLabel(userLastInfo.suggestedFromDate)}</strong>.
                </Alert>
              </Grid>
            )}

            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                size="small"
                type="date"
                label="From Date"
                value={form.fromDate}
                onChange={(e) => setForm((prev) => ({ ...prev, fromDate: e.target.value }))}
                InputLabelProps={{ shrink: true }}
              />
            </Grid>

            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                size="small"
                type="date"
                label="To Date"
                value={form.toDate}
                onChange={(e) => setForm((prev) => ({ ...prev, toDate: e.target.value }))}
                InputLabelProps={{ shrink: true }}
              />
            </Grid>

            {previewError && (
              <Grid item xs={12}>
                <Alert severity="error" sx={{ borderRadius: "10px" }}>
                  {previewError}
                </Alert>
              </Grid>
            )}

            {loadingPreview && (
              <Grid item xs={12}>
                <Paper
                  elevation={0}
                  sx={{
                    p: 2.5,
                    borderRadius: "12px",
                    bgcolor: subtleBg,
                    border: `1px solid ${borderColor}`,
                    display: "flex",
                    alignItems: "center",
                    gap: 1.5,
                  }}
                >
                  <CircularProgress size={20} />
                  <Typography variant="body2" sx={{ color: textSecondary }}>
                    Calculating Full KM from GPS route & attendance logs...
                  </Typography>
                </Paper>
              </Grid>
            )}

            {!loadingPreview && preview && (
              <Grid item xs={12}>
                {preview.hasOverlap && (
                  <Alert
                    severity="error"
                    icon={<WarningAmber />}
                    sx={{ mb: 2, borderRadius: "10px" }}
                    action={
                      preview.suggestedFromDate ? (
                        <Button
                          size="small"
                          color="inherit"
                          variant="outlined"
                          onClick={() => handleApplySuggestedDate(preview.suggestedFromDate)}
                        >
                          Start from {formatDateKeyLabel(preview.suggestedFromDate)}
                        </Button>
                      ) : null
                    }
                  >
                    <strong>Already Paid Overlap Detected:</strong> Selected dates overlap with{" "}
                    {preview.overlappingPayouts
                      .map(
                        (p) =>
                          `${formatDateKeyLabel(p.fromDateKey)} – ${formatDateKeyLabel(p.toDateKey)} (₹${formatRupees(p.totalAmount)})`
                      )
                      .join(", ")}
                    . Please choose non-overlapping dates.
                  </Alert>
                )}

                {!preview.hasOverlap && preview.totalFullKm <= 0 && (
                  <Alert severity="warning" sx={{ mb: 2, borderRadius: "10px" }}>
                    No travel KM was recorded for {formatDateKeyLabel(preview.fromDate)} to{" "}
                    {formatDateKeyLabel(preview.toDate)} (0.00 KM).
                  </Alert>
                )}

                <Paper
                  elevation={0}
                  sx={{
                    p: 2.25,
                    borderRadius: "12px",
                    bgcolor: isDark ? "rgba(37, 99, 235, 0.1)" : "#eff6ff",
                    border: `1px solid ${isDark ? "rgba(96, 165, 250, 0.3)" : "#bfdbfe"}`,
                  }}
                >
                  <Grid container spacing={2} alignItems="center">
                    <Grid item xs={6} sm={4}>
                      <Typography variant="caption" sx={{ color: textSecondary, fontWeight: 600 }}>
                        FULL KM TRAVELLED
                      </Typography>
                      <Typography variant="h6" sx={{ fontWeight: 800, color: textPrimary }}>
                        {Number(preview.totalFullKm || 0).toFixed(2)} KM
                      </Typography>
                      <Typography variant="caption" sx={{ color: textSecondary }}>
                        {preview.presentDays} active / {preview.daysCount} days
                      </Typography>
                    </Grid>

                    <Grid item xs={6} sm={3}>
                      <Typography variant="caption" sx={{ color: textSecondary, fontWeight: 600 }}>
                        RATE
                      </Typography>
                      <Typography variant="h6" sx={{ fontWeight: 700, color: textPrimary }}>
                        ₹{preview.ratePerKm} / KM
                      </Typography>
                    </Grid>

                    <Grid item xs={12} sm={5} sx={{ textAlign: { xs: "left", sm: "right" } }}>
                      <Typography variant="caption" sx={{ color: textSecondary, fontWeight: 600 }}>
                        PAYABLE KM SALARY
                      </Typography>
                      <Typography
                        variant="h4"
                        sx={{ fontWeight: 800, color: isDark ? "#34d399" : "#059669" }}
                      >
                        ₹{formatRupees(preview.totalAmount)}
                      </Typography>
                    </Grid>
                  </Grid>

                  {Array.isArray(preview.dailyBreakdown) && preview.dailyBreakdown.length > 0 && (
                    <Box sx={{ mt: 1.5 }}>
                      <Button
                        size="small"
                        onClick={() => setShowBreakdownInModal((v) => !v)}
                        endIcon={showBreakdownInModal ? <ExpandLess /> : <ExpandMore />}
                        sx={{ textTransform: "none", px: 0 }}
                      >
                        {showBreakdownInModal ? "Hide" : "View"} day-by-day KM breakdown ({preview.dailyBreakdown.length} days)
                      </Button>
                      <Collapse in={showBreakdownInModal}>
                        <TableContainer
                          sx={{
                            mt: 1,
                            maxHeight: 210,
                            borderRadius: "8px",
                            bgcolor: surfaceBg,
                            border: `1px solid ${borderColor}`,
                          }}
                        >
                          <Table size="small" stickyHeader>
                            <TableHead>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                                <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                                <TableCell sx={{ fontWeight: 700 }} align="right">
                                  Full KM
                                </TableCell>
                                <TableCell sx={{ fontWeight: 700 }} align="right">
                                  Amount (₹{KM_RATE}/KM)
                                </TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {preview.dailyBreakdown.map((day) => (
                                <TableRow key={day.dateKey}>
                                  <TableCell>{formatDateKeyLabel(day.dateKey)}</TableCell>
                                  <TableCell>{day.status || "-"}</TableCell>
                                  <TableCell align="right">{Number(day.fullKm || 0).toFixed(2)} KM</TableCell>
                                  <TableCell align="right">₹{formatRupees(day.amount)}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </Collapse>
                    </Box>
                  )}
                </Paper>
              </Grid>
            )}

            <Grid item xs={12} sm={6}>
              <FormControl fullWidth size="small">
                <InputLabel>Payment Mode</InputLabel>
                <Select
                  label="Payment Mode"
                  value={form.paymentMode}
                  onChange={(e) => setForm((prev) => ({ ...prev, paymentMode: e.target.value }))}
                >
                  {PAYMENT_MODES.map((mode) => (
                    <MenuItem key={mode} value={mode}>
                      {mode}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>

            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                size="small"
                label="Payment Reference / UTR (Optional)"
                placeholder="e.g. UPI Ref / Voucher No."
                value={form.paymentReference}
                onChange={(e) => setForm((prev) => ({ ...prev, paymentReference: e.target.value }))}
              />
            </Grid>

            <Grid item xs={12}>
              <TextField
                fullWidth
                size="small"
                multiline
                rows={2}
                label="Notes (Optional)"
                placeholder="e.g. KM expense settlement for Jan cycle"
                value={form.notes}
                onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
              />
            </Grid>
          </Grid>
        </DialogContent>

        <Divider sx={{ borderColor }} />

        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button
            onClick={() => setOpenCreateDialog(false)}
            disabled={submitting}
            sx={{ textTransform: "none" }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={handleSubmitPayout}
            disabled={
              submitting ||
              loadingPreview ||
              !preview ||
              preview.hasOverlap ||
              preview.totalFullKm <= 0
            }
            sx={{
              textTransform: "none",
              fontWeight: 700,
              borderRadius: "10px",
              bgcolor: "#059669",
              "&:hover": { bgcolor: "#047857" },
            }}
          >
            {submitting
              ? "Saving..."
              : preview && !preview.hasOverlap && preview.totalAmount > 0
                ? `Confirm & Pay ₹${formatRupees(preview.totalAmount)}`
                : "Confirm & Pay"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Detail Breakdown Modal */}
      <Dialog
        open={Boolean(detailPayout)}
        onClose={() => setDetailPayout(null)}
        maxWidth="sm"
        fullWidth
        PaperProps={{
          sx: { borderRadius: "16px", bgcolor: surfaceBg, backgroundImage: "none" },
        }}
      >
        {detailPayout && (
          <>
            <DialogTitle sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 800, color: textPrimary }}>
                  KM Payout Receipt — {formatPersonName(detailPayout.user)}
                </Typography>
                <Typography variant="caption" sx={{ color: textSecondary }}>
                  {formatDateKeyLabel(detailPayout.fromDateKey)} → {formatDateKeyLabel(detailPayout.toDateKey)}
                </Typography>
              </Box>
              <IconButton size="small" onClick={() => setDetailPayout(null)}>
                <Close />
              </IconButton>
            </DialogTitle>
            <Divider sx={{ borderColor }} />
            <DialogContent sx={{ pt: 2 }}>
              <Grid container spacing={1.5} sx={{ mb: 2 }}>
                <Grid item xs={4}>
                  <Typography variant="caption" sx={{ color: textSecondary }}>
                    Full KM
                  </Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, color: textPrimary }}>
                    {Number(detailPayout.totalFullKm || 0).toFixed(2)} KM
                  </Typography>
                </Grid>
                <Grid item xs={4}>
                  <Typography variant="caption" sx={{ color: textSecondary }}>
                    Rate
                  </Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, color: textPrimary }}>
                    ₹{detailPayout.ratePerKm || KM_RATE}/KM
                  </Typography>
                </Grid>
                <Grid item xs={4}>
                  <Typography variant="caption" sx={{ color: textSecondary }}>
                    Total Paid
                  </Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 800, color: isDark ? "#34d399" : "#059669" }}>
                    ₹{formatRupees(detailPayout.totalAmount)}
                  </Typography>
                </Grid>
              </Grid>

              <Typography variant="body2" sx={{ color: textSecondary, mb: 0.5 }}>
                <strong>Mode:</strong> {detailPayout.paymentMode}
                {detailPayout.paymentReference ? ` • Ref: ${detailPayout.paymentReference}` : ""}
              </Typography>
              <Typography variant="body2" sx={{ color: textSecondary, mb: 1.5 }}>
                <strong>Paid By:</strong> {formatPersonName(detailPayout.paidBy)} on{" "}
                {formatPaidAt(detailPayout.paidAt)}
              </Typography>
              {detailPayout.notes && (
                <Typography variant="body2" sx={{ color: textPrimary, mb: 2 }}>
                  <strong>Notes:</strong> {detailPayout.notes}
                </Typography>
              )}

              {Array.isArray(detailPayout.dailyBreakdown) && detailPayout.dailyBreakdown.length > 0 && (
                <TableContainer sx={{ maxHeight: 280, border: `1px solid ${borderColor}`, borderRadius: "10px" }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 700 }}>Date</TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                        <TableCell sx={{ fontWeight: 700 }} align="right">
                          Full KM
                        </TableCell>
                        <TableCell sx={{ fontWeight: 700 }} align="right">
                          Amount
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {detailPayout.dailyBreakdown.map((day) => (
                        <TableRow key={day.dateKey}>
                          <TableCell>{formatDateKeyLabel(day.dateKey)}</TableCell>
                          <TableCell>{day.status || "-"}</TableCell>
                          <TableCell align="right">{Number(day.fullKm || 0).toFixed(2)} KM</TableCell>
                          <TableCell align="right">₹{formatRupees(day.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
              <Button onClick={() => setDetailPayout(null)} sx={{ textTransform: "none" }}>
                Close
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
        PaperProps={{
          sx: { borderRadius: "14px", bgcolor: surfaceBg, backgroundImage: "none" },
        }}
      >
        <DialogTitle sx={{ fontWeight: 800, color: textPrimary }}>
          Delete KM Payout Entry?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ color: textSecondary }}>
            Are you sure you want to delete the ₹{formatRupees(deleteTarget?.totalAmount)} payout for{" "}
            <strong>{formatPersonName(deleteTarget?.user)}</strong> (
            {formatDateKeyLabel(deleteTarget?.fromDateKey)} → {formatDateKeyLabel(deleteTarget?.toDateKey)})? Once deleted, those dates become available to pay again.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteTarget(null)} disabled={deleting}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={handleConfirmDelete}
            disabled={deleting}
          >
            {deleting ? "Deleting..." : "Delete"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default KmPayoutSection;
