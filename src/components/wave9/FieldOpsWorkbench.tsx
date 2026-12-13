"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import {
  BatteryCharging,
  CalendarPlus,
  CheckCircle2,
  Compass,
  ExternalLink,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  Play,
  Radio,
  Settings,
  ShieldCheck,
  Square,
  Users,
  ZoomIn,
} from "lucide-react";
import {
  checkInFieldVisitAction,
  checkOutFieldVisitAction,
  createFieldRepVisitAction,
  recordFieldRepGpsPingAction,
  saveFieldTrackingSettingsAction,
  setCustomerGeoLocationAction,
  upsertFieldRepProfileAction,
} from "@/app/actions/wave9";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import { formatMoney } from "@/lib/accounting/format";
import { cn } from "@/lib/utils";
import type {
  BranchRecord,
  CustomerGeoRecord,
  EmployeeRecord,
  FieldRepLocationPingRecord,
  FieldRepProfileRecord,
  FieldRepVisitRecord,
  FieldTrackingSettingsRecord,
  SalesInvoiceRecord,
  TenantMemberOption,
} from "@/types";

export type FieldOpsTabKey =
  | "radar"
  | "checkin"
  | "visits"
  | "reps"
  | "customers_geo"
  | "settings";

interface FieldOpsWorkbenchProps {
  initialTab?: FieldOpsTabKey;
  currencyCode: string;
  currentUserId: string;
  initialSettings: FieldTrackingSettingsRecord;
  initialReps: FieldRepProfileRecord[];
  initialVisits: FieldRepVisitRecord[];
  initialPings: FieldRepLocationPingRecord[];
  initialCustomers: CustomerGeoRecord[];
  employees: EmployeeRecord[];
  branches: BranchRecord[];
  members: TenantMemberOption[];
  recentSalesInvoices: Array<
    Pick<SalesInvoiceRecord, "id" | "invoice_number" | "customer_id" | "grand_total">
  >;
  canCheckin: boolean;
  canManage: boolean;
}

interface LiveCoordsState {
  lat: number;
  lng: number;
  accuracy: number | null;
  speedKmh: number | null;
  headingDeg: number | null;
  batteryPct: number | null;
  capturedAt: string;
}

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const r = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(r * 2 * Math.asin(Math.min(1, Math.sqrt(a))));
}

function isRepStale(lastPingAt: string | null, staleMinutes: number): boolean {
  if (!lastPingAt) return true;
  return Date.now() - new Date(lastPingAt).getTime() > staleMinutes * 60_000;
}

export function FieldOpsWorkbench({
  initialTab = "radar",
  currencyCode,
  currentUserId,
  initialSettings,
  initialReps,
  initialVisits,
  initialPings,
  initialCustomers,
  employees,
  branches,
  members,
  recentSalesInvoices,
  canCheckin,
  canManage,
}: FieldOpsWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const [tab, setTab] = useState<FieldOpsTabKey>(initialTab);
  const [settings, setSettings] = useState<FieldTrackingSettingsRecord>(initialSettings);
  const [reps, setReps] = useState<FieldRepProfileRecord[]>(initialReps);
  const [visits, setVisits] = useState<FieldRepVisitRecord[]>(initialVisits);
  const [pings, setPings] = useState<FieldRepLocationPingRecord[]>(initialPings);
  const [customers, setCustomers] = useState<CustomerGeoRecord[]>(initialCustomers);

  // Selected rep for Radar & Check-In Console
  const defaultRepId = useMemo(
    () => reps.find((r) => r.user_id === currentUserId)?.id ?? reps[0]?.id ?? "",
    [reps, currentUserId]
  );
  const [selectedRepId, setSelectedRepId] = useState(defaultRepId);

  // Radar display controls
  const [radarZoom, setRadarZoom] = useState<1 | 2 | 4>(1);
  const [showStreetOsm, setShowStreetOsm] = useState(false);

  // Hardware GPS state
  const [liveCoords, setLiveCoords] = useState<LiveCoordsState | null>(null);
  const [capturingGps, setCapturingGps] = useState(false);
  const [liveBroadcastOn, setLiveBroadcastOn] = useState(false);

  // Check-in / Check-out Console state
  const [checkinCustomerId, setCheckinCustomerId] = useState(customers[0]?.id ?? "");
  const [checkinPurpose, setCheckinPurpose] = useState<
    "sales_order" | "collection" | "merchandising" | "support" | "discovery"
  >("sales_order");
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  // Check-out form state
  const [checkoutOutcome, setCheckoutOutcome] = useState<
    "order_placed" | "payment_collected" | "follow_up_needed" | "customer_absent" | "rejected"
  >("order_placed");
  const [checkoutAmount, setCheckoutAmount] = useState("0");
  const [checkoutInvoiceId, setCheckoutInvoiceId] = useState("");
  const [checkoutNotes, setCheckoutNotes] = useState("");

  // Plan visit state
  const [planRepId, setPlanRepId] = useState(defaultRepId);
  const [planCustId, setPlanCustId] = useState(customers[0]?.id ?? "");
  const [planDate, setPlanDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [planPurpose, setPlanPurpose] = useState<
    "sales_order" | "collection" | "merchandising" | "support" | "discovery"
  >("sales_order");
  const [planNotes, setPlanNotes] = useState("");

  // New / Edit Rep form state
  const [repFormId, setRepFormId] = useState<string>("");
  const [repCode, setRepCode] = useState("");
  const [repName, setRepName] = useState("");
  const [repPhone, setRepPhone] = useState("");
  const [repBranchId, setRepBranchId] = useState(branches[0]?.id ?? "");
  const [repUserId, setRepUserId] = useState("");
  const [repEmpId, setRepEmpId] = useState("");
  const [repVehicle, setRepVehicle] = useState<"car" | "motorcycle" | "van" | "foot">("car");
  const [repPlate, setRepPlate] = useState("");
  const [repRegion, setRepRegion] = useState("");
  const [repTarget, setRepTarget] = useState("8");

  // Customer Geo-pinning manual filter
  const [custGeoSearch, setCustGeoSearch] = useState("");
  const [pinningCustomerId, setPinningCustomerId] = useState("");
  const [pinLat, setPinLat] = useState("");
  const [pinLng, setPinLng] = useState("");
  const [pinRadiusOverride, setPinRadiusOverride] = useState("");

  const selectedRep = useMemo(
    () => reps.find((r) => r.id === selectedRepId) ?? reps[0] ?? null,
    [reps, selectedRepId]
  );

  const activeRepVisit = useMemo(
    () =>
      visits.find(
        (v) => v.rep_id === (selectedRep?.id ?? "") && v.status === "in_progress"
      ) ?? null,
    [visits, selectedRep]
  );

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c.id === checkinCustomerId) ?? null,
    [customers, checkinCustomerId]
  );

  const previewDistanceMeters = useMemo(() => {
    if (!selectedCustomerObj?.latitude || !selectedCustomerObj?.longitude) return null;
    const lat = liveCoords?.lat ?? (manualLat ? Number(manualLat) : null);
    const lng = liveCoords?.lng ?? (manualLng ? Number(manualLng) : null);
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) return null;
    return haversineMeters(lat, lng, selectedCustomerObj.latitude, selectedCustomerObj.longitude);
  }, [selectedCustomerObj, liveCoords, manualLat, manualLng]);

  const captureBrowserGps = useCallback(async (): Promise<LiveCoordsState | null> => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      pushToast({
        title: "GPS غير متاح",
        description: "المتصفح الحالي لا يدعم تحديد الموقع الجغرافي (Geolocation).",
        variant: "error",
      });
      return null;
    }
    setCapturingGps(true);
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0,
        });
      });

      let batteryPct: number | null = null;
      const navWithBat = navigator as Navigator & {
        getBattery?: () => Promise<{ level: number }>;
      };
      if (navWithBat.getBattery) {
        try {
          const bat = await navWithBat.getBattery();
          batteryPct = Math.round((bat.level ?? 1) * 100);
        } catch {
          batteryPct = null;
        }
      }

      const coords: LiveCoordsState = {
        lat: Number(pos.coords.latitude.toFixed(7)),
        lng: Number(pos.coords.longitude.toFixed(7)),
        accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
        speedKmh:
          pos.coords.speed != null && !Number.isNaN(pos.coords.speed)
            ? Number((pos.coords.speed * 3.6).toFixed(1))
            : null,
        headingDeg:
          pos.coords.heading != null && !Number.isNaN(pos.coords.heading)
            ? Math.round(pos.coords.heading)
            : null,
        batteryPct,
        capturedAt: new Date().toISOString(),
      };
      setLiveCoords(coords);
      return coords;
    } catch (err) {
      const msg =
        err instanceof GeolocationPositionError
          ? err.code === 1
            ? "تم رفض صلاحية الموقع من المتصفح — يرجى السماح بالوصول إلى الموقع (Location)."
            : "تعذّر التقاط إشارة GPS حاليًا."
          : "فشل قراءة إحداثيات GPS.";
      pushToast({ title: "خطأ GPS", description: msg, variant: "error" });
      return null;
    } finally {
      setCapturingGps(false);
    }
  }, [pushToast]);

  // Live GPS Broadcast interval when enabled
  useEffect(() => {
    if (!liveBroadcastOn || !selectedRep || !settings.is_tracking_enabled) return;

    const sendPing = async () => {
      const coords = await captureBrowserGps();
      if (!coords) return;
      const res = await recordFieldRepGpsPingAction({
        repId: selectedRep.id,
        eventType: "live_ping",
        latitude: coords.lat,
        longitude: coords.lng,
        accuracyM: coords.accuracy,
        speedKmh: coords.speedKmh,
        headingDeg: coords.headingDeg,
        batteryPct: coords.batteryPct,
        gpsSource: "browser_gps",
      });
      if (res.status === "success" && res.data) {
        setReps((prev) => prev.map((r) => (r.id === res.data!.id ? res.data! : r)));
        setPings((prev) => [
          {
            id: `local-${Date.now()}`,
            tenant_id: res.data!.tenant_id,
            branch_id: res.data!.branch_id,
            rep_id: res.data!.id,
            visit_id: null,
            event_type: "live_ping",
            latitude: coords.lat,
            longitude: coords.lng,
            accuracy_m: coords.accuracy,
            speed_kmh: coords.speedKmh,
            heading_deg: coords.headingDeg,
            battery_pct: coords.batteryPct,
            distance_from_target_m: null,
            is_within_geofence: null,
            gps_source: "browser_gps",
            notes: "بث حي تلقائي",
            recorded_at: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
    };

    const intervalMs = Math.max(15, settings.ping_interval_seconds) * 1000;
    const timer = window.setInterval(() => {
      void sendPing();
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [liveBroadcastOn, selectedRep, settings, captureBrowserGps]);

  // Radar Bounding Box Projection
  const radarBounds = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = [];
    for (const r of reps) {
      if (r.last_latitude != null && r.last_longitude != null) {
        pts.push({ lat: r.last_latitude, lng: r.last_longitude });
      }
    }
    for (const c of customers) {
      if (c.latitude != null && c.longitude != null) {
        pts.push({ lat: c.latitude, lng: c.longitude });
      }
    }
    if (liveCoords) pts.push({ lat: liveCoords.lat, lng: liveCoords.lng });

    if (pts.length === 0) {
      return { minLat: 30.0, maxLat: 30.12, minLng: 31.18, maxLng: 31.32, hasCoords: false };
    }

    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const centerLat =
      selectedRep?.last_latitude ?? (Math.min(...lats) + Math.max(...lats)) / 2;
    const centerLng =
      selectedRep?.last_longitude ?? (Math.min(...lngs) + Math.max(...lngs)) / 2;

    const rawSpanLat = Math.max(0.02, Math.max(...lats) - Math.min(...lats));
    const rawSpanLng = Math.max(0.02, Math.max(...lngs) - Math.min(...lngs));
    const spanLat = (rawSpanLat * 1.35) / radarZoom;
    const spanLng = (rawSpanLng * 1.35) / radarZoom;

    return {
      minLat: centerLat - spanLat / 2,
      maxLat: centerLat + spanLat / 2,
      minLng: centerLng - spanLng / 2,
      maxLng: centerLng + spanLng / 2,
      hasCoords: true,
    };
  }, [reps, customers, liveCoords, selectedRep, radarZoom]);

  const projectCoord = (lat: number, lng: number) => {
    const x =
      ((lng - radarBounds.minLng) / Math.max(0.0001, radarBounds.maxLng - radarBounds.minLng)) *
        560 +
      40;
    const y =
      320 -
      ((lat - radarBounds.minLat) / Math.max(0.0001, radarBounds.maxLat - radarBounds.minLat)) *
        280;
    return { x, y };
  };

  const selectedRepTrailPoints = useMemo(() => {
    if (!selectedRep) return "";
    return pings
      .filter((p) => p.rep_id === selectedRep.id)
      .slice(0, 25)
      .reverse()
      .map((p) => {
        const pt = projectCoord(p.latitude, p.longitude);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(" ");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pings, selectedRep, radarBounds]);

  const osmFocus = useMemo(() => {
    if (selectedRep?.last_latitude != null && selectedRep?.last_longitude != null) {
      return { lat: selectedRep.last_latitude, lng: selectedRep.last_longitude };
    }
    const pinnedCust = customers.find((c) => c.latitude != null && c.longitude != null);
    if (pinnedCust?.latitude != null && pinnedCust?.longitude != null) {
      return { lat: pinnedCust.latitude, lng: pinnedCust.longitude };
    }
    if (liveCoords) return { lat: liveCoords.lat, lng: liveCoords.lng };
    return { lat: 30.0444, lng: 31.2357 };
  }, [selectedRep, customers, liveCoords]);

  // Actions handlers
  const handleShiftEvent = async (
    eventType: "shift_start" | "live_ping" | "break" | "shift_end"
  ) => {
    if (!selectedRep) return;
    const coords = await captureBrowserGps();
    startTransition(async () => {
      const res = await recordFieldRepGpsPingAction({
        repId: selectedRep.id,
        eventType,
        latitude: coords?.lat ?? liveCoords?.lat ?? null,
        longitude: coords?.lng ?? liveCoords?.lng ?? null,
        accuracyM: coords?.accuracy ?? liveCoords?.accuracy ?? null,
        speedKmh: coords?.speedKmh ?? null,
        headingDeg: coords?.headingDeg ?? null,
        batteryPct: coords?.batteryPct ?? null,
        gpsSource: coords ? "browser_gps" : "manual_override",
      });
      if (res.status === "success" && res.data) {
        setReps((prev) => prev.map((r) => (r.id === res.data!.id ? res.data! : r)));
        if (eventType === "shift_end") setLiveBroadcastOn(false);
        pushToast({ title: "تم التحديث", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّر التنفيذ", description: res.message, variant: "error" });
      }
    });
  };

  const handleVisitCheckIn = async (plannedVisitId?: string) => {
    if (!selectedRep) return;
    let lat = liveCoords?.lat ?? null;
    let lng = liveCoords?.lng ?? null;
    let acc = liveCoords?.accuracy ?? null;
    let gpsSource: "browser_gps" | "manual_override" = "browser_gps";

    if (lat == null || lng == null) {
      const captured = await captureBrowserGps();
      if (captured) {
        lat = captured.lat;
        lng = captured.lng;
        acc = captured.accuracy;
      } else if (!settings.require_gps_for_check_in && manualLat && manualLng) {
        lat = Number(manualLat);
        lng = Number(manualLng);
        gpsSource = "manual_override";
      }
    }

    startTransition(async () => {
      const res = await checkInFieldVisitAction({
        visitId: plannedVisitId || null,
        repId: selectedRep.id,
        customerId: checkinCustomerId,
        visitPurpose: checkinPurpose,
        latitude: lat,
        longitude: lng,
        accuracyM: acc,
        gpsSource,
        overrideReason: overrideReason || null,
      });
      if (res.status === "success" && res.data) {
        setVisits((prev) => {
          const exists = prev.some((v) => v.id === res.data!.id);
          return exists
            ? prev.map((v) => (v.id === res.data!.id ? { ...v, ...res.data! } : v))
            : [
                {
                  ...res.data!,
                  rep_name_ar: selectedRep.display_name_ar,
                  customer_name_ar: selectedCustomerObj?.name_ar ?? "عميل",
                },
                ...prev,
              ];
        });
        setReps((prev) =>
          prev.map((r) =>
            r.id === selectedRep.id
              ? {
                  ...r,
                  current_shift_status: "on_visit",
                  last_latitude: lat ?? r.last_latitude,
                  last_longitude: lng ?? r.last_longitude,
                  last_ping_at: new Date().toISOString(),
                }
              : r
          )
        );
        pushToast({
          title: "تم تسجيل الوصول",
          description:
            res.data.is_within_geofence === false
              ? `تم التسجيل مع تنبيه مخالفة نطاق جغرافي (${Math.round(res.data.check_in_distance_m ?? 0)}م).`
              : res.message,
          variant: res.data.is_within_geofence === false ? "info" : "success",
        });
      } else {
        pushToast({ title: "تعذّر تسجيل الوصول", description: res.message, variant: "error" });
      }
    });
  };

  const handleVisitCheckOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRepVisit) return;
    const coords = liveCoords ?? (await captureBrowserGps());
    startTransition(async () => {
      const res = await checkOutFieldVisitAction({
        visitId: activeRepVisit.id,
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
        outcome: checkoutOutcome,
        collectedAmount: Number(checkoutAmount || 0),
        linkedSalesInvoiceId: checkoutInvoiceId || null,
        outcomeNotes: checkoutNotes || null,
      });
      if (res.status === "success" && res.data) {
        setVisits((prev) =>
          prev.map((v) => (v.id === activeRepVisit.id ? { ...v, ...res.data! } : v))
        );
        setReps((prev) =>
          prev.map((r) =>
            r.id === activeRepVisit.rep_id ? { ...r, current_shift_status: "active_shift" } : r
          )
        );
        setCheckoutAmount("0");
        setCheckoutNotes("");
        pushToast({ title: "تم إغلاق الزيارة", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handlePlanVisit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createFieldRepVisitAction({
        repId: planRepId,
        customerId: planCustId,
        plannedDate: planDate,
        visitPurpose: planPurpose,
        notes: planNotes,
      });
      if (res.status === "success" && res.data) {
        const rName = reps.find((r) => r.id === planRepId)?.display_name_ar ?? "—";
        const cName = customers.find((c) => c.id === planCustId)?.name_ar ?? "—";
        setVisits((prev) => [
          { ...res.data!, rep_name_ar: rName, customer_name_ar: cName },
          ...prev,
        ]);
        setPlanNotes("");
        pushToast({ title: "تمت الجدولة", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveRep = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertFieldRepProfileAction({
        repId: repFormId || null,
        branchId: repBranchId || null,
        userId: repUserId || null,
        employeeId: repEmpId || null,
        repCode: repCode || null,
        displayNameAr: repName,
        phone: repPhone || null,
        vehicleType: repVehicle,
        plateNumber: repPlate || null,
        assignedRegionAr: repRegion || null,
        dailyVisitTarget: Number(repTarget || 8),
        isActive: true,
      });
      if (res.status === "success" && res.data) {
        setReps((prev) => {
          const exists = prev.some((r) => r.id === res.data!.id);
          return exists
            ? prev.map((r) => (r.id === res.data!.id ? res.data! : r))
            : [...prev, res.data!];
        });
        if (!selectedRepId) setSelectedRepId(res.data.id);
        setRepFormId("");
        setRepCode("");
        setRepName("");
        setRepPhone("");
        setRepPlate("");
        setRepRegion("");
        pushToast({ title: "تم حفظ المندوب", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّر الحفظ", description: res.message, variant: "error" });
      }
    });
  };

  const handlePinCustomerFromGps = async (customerId: string) => {
    const coords = await captureBrowserGps();
    if (!coords) return;
    startTransition(async () => {
      const res = await setCustomerGeoLocationAction({
        customerId,
        latitude: coords.lat,
        longitude: coords.lng,
      });
      if (res.status === "success") {
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === customerId
              ? { ...c, latitude: coords.lat, longitude: coords.lng, geo_updated_at: new Date().toISOString() }
              : c
          )
        );
        pushToast({ title: "تم التثبيت", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveCustomerManualGeo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinningCustomerId) return;
    const lat = Number(pinLat);
    const lng = Number(pinLng);
    startTransition(async () => {
      const res = await setCustomerGeoLocationAction({
        customerId: pinningCustomerId,
        latitude: lat,
        longitude: lng,
        geofenceRadiusOverrideM: pinRadiusOverride ? Number(pinRadiusOverride) : null,
      });
      if (res.status === "success") {
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === pinningCustomerId
              ? {
                  ...c,
                  latitude: lat,
                  longitude: lng,
                  geofence_radius_override_m: pinRadiusOverride ? Number(pinRadiusOverride) : null,
                  geo_updated_at: new Date().toISOString(),
                }
              : c
          )
        );
        setPinningCustomerId("");
        pushToast({ title: "تم التحديث", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّر الحفظ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await saveFieldTrackingSettingsAction({
        is_tracking_enabled: settings.is_tracking_enabled,
        require_gps_for_check_in: settings.require_gps_for_check_in,
        geofence_radius_meters: settings.geofence_radius_meters,
        block_out_of_range_check_in: settings.block_out_of_range_check_in,
        max_acceptable_accuracy_meters: settings.max_acceptable_accuracy_meters,
        ping_interval_seconds: settings.ping_interval_seconds,
        stale_offline_minutes: settings.stale_offline_minutes,
        workday_start_time: settings.workday_start_time,
        workday_end_time: settings.workday_end_time,
        track_only_during_shift: settings.track_only_during_shift,
        auto_alert_on_geofence_breach: settings.auto_alert_on_geofence_breach,
        retain_ping_history_days: settings.retain_ping_history_days,
      });
      if (res.status === "success" && res.data) {
        setSettings(res.data);
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
      } else {
        pushToast({ title: "تعذّر الحفظ", description: res.message, variant: "error" });
      }
    });
  };

  const visitCols: DataTableColumn<FieldRepVisitRecord>[] = [
    {
      id: "num",
      header: "الرقم",
      accessor: (r) => r.visit_number,
      sortable: true,
      render: (r) => <span className="font-mono text-xs font-bold">{r.visit_number}</span>,
    },
    {
      id: "date",
      header: "التاريخ",
      accessor: (r) => r.planned_date,
      sortable: true,
      render: (r) => <span className="font-mono text-xs">{r.planned_date}</span>,
    },
    {
      id: "rep",
      header: "المندوب",
      accessor: (r) => r.rep_name_ar ?? "",
      sortable: true,
    },
    {
      id: "cust",
      header: "العميل",
      accessor: (r) => r.customer_name_ar ?? "",
      sortable: true,
    },
    {
      id: "status",
      header: "الحالة",
      accessor: (r) => r.status,
      render: (r) => (
        <Badge
          variant={
            r.status === "completed"
              ? "emerald"
              : r.status === "in_progress"
              ? "brand"
              : r.status === "missed" || r.status === "cancelled"
              ? "rose"
              : "amber"
          }
        >
          {r.status === "completed"
            ? "مكتملة"
            : r.status === "in_progress"
            ? "جارية"
            : r.status === "planned"
            ? "مجدولة"
            : r.status === "missed"
            ? "فائتة"
            : "ملغاة"}
        </Badge>
      ),
    },
    {
      id: "geo",
      header: "التحقق الجغرافي",
      accessor: (r) => r.check_in_distance_m ?? -1,
      render: (r) =>
        r.is_within_geofence === true ? (
          <Badge variant="emerald">داخل النطاق ({Math.round(r.check_in_distance_m ?? 0)}م)</Badge>
        ) : r.is_within_geofence === false ? (
          <Badge variant="rose">خارج النطاق ({Math.round(r.check_in_distance_m ?? 0)}م)</Badge>
        ) : (
          <span className="text-[11px] text-slate-400">غير محدد</span>
        ),
    },
    {
      id: "collected",
      header: "التحصيل",
      accessor: (r) => r.collected_amount,
      align: "end",
      render: (r) => (
        <span className="font-mono text-xs font-bold">
          {formatMoney(r.collected_amount, currencyCode)}
        </span>
      ),
    },
  ];

  const activeRepsCount = reps.filter(
    (r) => r.is_active && (r.current_shift_status === "active_shift" || r.current_shift_status === "on_visit")
  ).length;
  const completedVisitsCount = visits.filter((v) => v.status === "completed").length;
  const breachCount = visits.filter((v) => v.is_within_geofence === false).length;
  const pinnedCustomersCount = customers.filter(
    (c) => c.latitude != null && c.longitude != null
  ).length;

  return (
    <div className="space-y-6">
      {/* Live KPI Summary */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">مناديب في الميدان الآن</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-brand-700 dark:text-brand-300">
            {activeRepsCount} / {reps.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">زيارات مكتملة</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
            {completedVisitsCount} / {visits.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">عملاء مثبّتة إحداثياتهم</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900 dark:text-white">
            {pinnedCustomersCount} / {customers.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">نطاق جغرافي / مخالفات</p>
          <p className="mt-1 font-mono text-base font-extrabold text-slate-900 dark:text-white">
            {settings.geofence_radius_meters}م ·{" "}
            <span className={breachCount > 0 ? "text-rose-600" : "text-emerald-600"}>
              {breachCount} مخالفة
            </span>
          </p>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-white/95 bg-white/90 p-1.5 shadow-card ring-1 ring-slate-200/80 dark:border-slate-800 dark:bg-slate-900 dark:ring-slate-800">
        {(
          [
            { id: "radar", label: "الرادار والخريطة الحية (GPS)", icon: Radio },
            { id: "checkin", label: "تسجيل الوردية والزيارة الميدانية", icon: LocateFixed },
            { id: "visits", label: `جدول وتقارير الزيارات (${visits.length})`, icon: CalendarPlus },
            { id: "reps", label: `المناديب (${reps.length})`, icon: Users },
            { id: "customers_geo", label: `إحداثيات العملاء (${pinnedCustomersCount})`, icon: MapPin },
            { id: "settings", label: "إعدادات التتبع والنطاق الجغرافي", icon: Settings },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-all",
                tab === item.id
                  ? "bg-gradient-to-l from-brand-700 to-brand-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Live Tactical Radar + OpenStreetMap + Rep Cards */}
      {tab === "radar" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Card className="p-5 xl:col-span-8">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  خريطة التتبع الجغرافي الحية ونطاق العملاء (Geofence Radar)
                </h2>
                <p className="text-[11px] text-slate-500">
                  انقر على أي مندوب لمراجعة مسار حركته (Trail) أو التبديل إلى خريطة الشوارع OpenStreetMap
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStreetOsm((v) => !v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold",
                    showStreetOsm
                      ? "border-brand-600 bg-brand-700 text-white"
                      : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  )}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  <span>{showStreetOsm ? "العودة للرادار التفاعلي" : "عرض خريطة الشوارع OSM"}</span>
                </button>
                <a
                  href={`https://www.google.com/maps?q=${osmFocus.lat},${osmFocus.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Google Maps</span>
                </a>
                <button
                  type="button"
                  onClick={() => setRadarZoom((z) => (z === 1 ? 2 : z === 2 ? 4 : 1))}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-mono text-xs font-bold dark:border-slate-700"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  <span>{radarZoom}x</span>
                </button>
              </div>
            </div>

            {showStreetOsm ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700">
                <iframe
                  title="خريطة الشوارع OpenStreetMap"
                  className="h-[360px] w-full"
                  src={`https://www.openstreetmap.org/export/embed.html?bbox=${osmFocus.lng - 0.025},${osmFocus.lat - 0.02},${osmFocus.lng + 0.025},${osmFocus.lat + 0.02}&layer=mapnik&marker=${osmFocus.lat},${osmFocus.lng}`}
                />
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 p-3 text-white dark:border-slate-800">
                <svg viewBox="0 0 640 360" className="h-[340px] w-full">
                  <defs>
                    <radialGradient id="radarSweep" cx="50%" cy="50%" r="50%">
                      <stop offset="0%" stopColor="#2563EB" stopOpacity="0.24" />
                      <stop offset="100%" stopColor="#0F172A" stopOpacity="0.0" />
                    </radialGradient>
                  </defs>
                  <rect width="640" height="360" rx="14" fill="#091224" />
                  <circle cx="320" cy="180" r="155" fill="url(#radarSweep)" stroke="#1E3A8A" strokeOpacity="0.4" />
                  <circle cx="320" cy="180" r="95" fill="none" stroke="#1E40AF" strokeOpacity="0.3" strokeDasharray="4 4" />
                  <line x1="20" y1="180" x2="620" y2="180" stroke="#1E293B" strokeWidth="1" />
                  <line x1="320" y1="20" x2="320" y2="340" stroke="#1E293B" strokeWidth="1" />

                  {/* Selected Rep Breadcrumb Polyline */}
                  {selectedRepTrailPoints ? (
                    <polyline
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="2.4"
                      strokeDasharray="5 4"
                      points={selectedRepTrailPoints}
                    />
                  ) : null}

                  {/* Pinned Customers + Geofence Circles */}
                  {customers
                    .filter((c) => c.latitude != null && c.longitude != null)
                    .map((c) => {
                      const pt = projectCoord(c.latitude!, c.longitude!);
                      return (
                        <g key={c.id}>
                          <circle cx={pt.x} cy={pt.y} r="14" fill="#10B981" fillOpacity="0.14" stroke="#10B981" strokeOpacity="0.45" strokeDasharray="3 2" />
                          <rect x={pt.x - 4} y={pt.y - 4} width="8" height="8" rx="2" fill="#10B981" />
                          <text x={pt.x + 8} y={pt.y + 3} fontSize="9.5" fill="#A7F3D0">
                            {c.name_ar.slice(0, 14)}
                          </text>
                        </g>
                      );
                    })}

                  {/* Field Representatives Markers */}
                  {reps
                    .filter((r) => r.last_latitude != null && r.last_longitude != null)
                    .map((r) => {
                      const pt = projectCoord(r.last_latitude!, r.last_longitude!);
                      const isSel = r.id === selectedRep?.id;
                      const color =
                        r.current_shift_status === "on_visit"
                          ? "#10B981"
                          : r.current_shift_status === "active_shift"
                          ? "#3B82F6"
                          : "#F59E0B";
                      return (
                        <g
                          key={r.id}
                          onClick={() => setSelectedRepId(r.id)}
                          className="cursor-pointer"
                        >
                          <circle cx={pt.x} cy={pt.y} r={isSel ? 18 : 11} fill={color} fillOpacity="0.22" />
                          <circle cx={pt.x} cy={pt.y} r="6.5" fill={color} stroke="white" strokeWidth="2" />
                          <text x={pt.x + 10} y={pt.y - 4} fontSize="10.5" fontWeight="bold" fill="#FFFFFF">
                            {r.display_name_ar}
                          </text>
                        </g>
                      );
                    })}
                </svg>

                {!radarBounds.hasCoords ? (
                  <div className="mt-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    لا توجد إحداثيات GPS مسجلة بعد — انتقل إلى تبويب &quot;تسجيل الوردية&quot; أو &quot;إحداثيات العملاء&quot; لالتقاط أول موقع فعلي عبر المتصفح.
                  </div>
                ) : null}
              </div>
            )}
          </Card>

          <Card className="flex flex-col justify-between p-5 xl:col-span-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                حالة المناديب الميدانيين (Live Telemetry)
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                يُعتبر المندوب غير متصل إذا تجاوز {settings.stale_offline_minutes} دقيقة بدون إشارة
              </p>

              <div className="mt-4 max-h-[340px] space-y-2.5 overflow-y-auto">
                {reps.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    لا يوجد مناديب مضافون بعد. أضف المناديب من تبويب &quot;المناديب&quot;.
                  </p>
                ) : (
                  reps.map((r) => {
                    const stale = isRepStale(r.last_ping_at, settings.stale_offline_minutes);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRepId(r.id)}
                        className={cn(
                          "w-full rounded-2xl border p-3 text-start transition-all",
                          r.id === selectedRep?.id
                            ? "border-brand-400 bg-brand-50/70 ring-1 ring-brand-300 dark:border-brand-700 dark:bg-brand-950/30"
                            : "border-slate-200 bg-white hover:border-brand-200 dark:border-slate-800 dark:bg-slate-900"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {r.display_name_ar}{" "}
                            <span className="font-mono text-[10px] text-slate-400">({r.rep_code})</span>
                          </span>
                          <Badge variant={stale ? "slate" : r.current_shift_status === "on_visit" ? "emerald" : "brand"}>
                            {stale
                              ? "بانتظار إشارة"
                              : r.current_shift_status === "on_visit"
                              ? "في زيارة"
                              : "متصل"}
                          </Badge>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[10px] text-slate-500">
                          {r.last_latitude != null ? (
                            <span>
                              {r.last_latitude.toFixed(4)}, {r.last_longitude?.toFixed(4)}
                            </span>
                          ) : (
                            <span>بدون إحداثيات</span>
                          )}
                          {r.last_battery_pct != null ? (
                            <span className="inline-flex items-center gap-0.5">
                              <BatteryCharging className="h-3 w-3 text-emerald-500" />
                              {r.last_battery_pct}%
                            </span>
                          ) : null}
                          {r.last_ping_at ? (
                            <span>{r.last_ping_at.slice(11, 16)}</span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 2: Rep Shift & Visit Check-In Console */}
      {tab === "checkin" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <Card className="space-y-4 p-5 xl:col-span-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                وحدة تحكم وردية المندوب والبث الحي (GPS)
              </h3>
              <Badge variant={liveBroadcastOn ? "emerald" : "slate"}>
                {liveBroadcastOn ? "بث حي نشط" : "بث متوقف"}
              </Badge>
            </div>

            {!canCheckin && !canManage ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                تحتاج إلى صلاحية <code className="font-mono">field_ops.checkin</code> لتسجيل الوصول أو بدء الوردية.
              </p>
            ) : reps.length === 0 ? (
              <p className="text-xs text-slate-500">أضف مندوبًا واحدًا على الأقل من تبويب &quot;المناديب&quot; للبدء.</p>
            ) : (
              <>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    اختر المندوب
                  </label>
                  <select
                    value={selectedRep?.id ?? ""}
                    onChange={(e) => setSelectedRepId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold dark:border-slate-700 dark:bg-slate-800"
                  >
                    {reps.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.display_name_ar} ({r.rep_code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      إحداثيات GPS الحالية للجهاز
                    </span>
                    <button
                      type="button"
                      disabled={capturingGps}
                      onClick={() => void captureBrowserGps()}
                      className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-brand-800 disabled:opacity-50"
                    >
                      <Navigation className="h-3 w-3" />
                      <span>{capturingGps ? "جارٍ الالتقاط..." : "التقاط الموقع الآن"}</span>
                    </button>
                  </div>
                  {liveCoords ? (
                    <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      <span>Lat: {liveCoords.lat}</span>
                      <span>Lng: {liveCoords.lng}</span>
                      <span>الدقة: ±{liveCoords.accuracy ?? "—"}م</span>
                      <span>البطارية: {liveCoords.batteryPct != null ? `${liveCoords.batteryPct}%` : "—"}</span>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11px] text-slate-400">
                      لم يتم التقاط GPS بعد — اضغط &quot;التقاط الموقع الآن&quot; أو ابدأ الوردية وسيُطلب إذن الموقع.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => void handleShiftEvent("shift_start")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 font-bold text-white hover:bg-emerald-700"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>بدء الوردية (GPS)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => void handleShiftEvent("shift_end")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2.5 font-bold text-rose-700 hover:bg-rose-100"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>إنهاء الوردية</span>
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => void handleShiftEvent("live_ping")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 py-2 font-bold text-brand-700 hover:bg-brand-100"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span>إرسال نقطة موقع</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveBroadcastOn((v) => !v)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 font-bold",
                      liveBroadcastOn
                        ? "border-emerald-500 bg-emerald-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    )}
                  >
                    <Radio className="h-3.5 w-3.5" />
                    <span>{liveBroadcastOn ? "إيقاف البث التلقائي" : `بث كل ${settings.ping_interval_seconds}ث`}</span>
                  </button>
                </div>
              </>
            )}
          </Card>

          <Card className="space-y-4 p-5 xl:col-span-7">
            {activeRepVisit ? (
              <form onSubmit={handleVisitCheckOut} className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <Badge variant="emerald">زيارة جارية حاليًا — {activeRepVisit.visit_number}</Badge>
                    <h3 className="mt-1 text-base font-extrabold text-slate-900 dark:text-white">
                      {activeRepVisit.customer_name_ar}
                    </h3>
                  </div>
                  <span className="font-mono text-xs text-slate-500">
                    بدأت: {activeRepVisit.check_in_at?.slice(11, 16) ?? "—"}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">نتيجة الزيارة</label>
                    <select
                      value={checkoutOutcome}
                      onChange={(e) =>
                        setCheckoutOutcome(
                          e.target.value as
                            | "order_placed"
                            | "payment_collected"
                            | "follow_up_needed"
                            | "customer_absent"
                            | "rejected"
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="order_placed">تم تحرير طلب / فاتورة بيع</option>
                      <option value="payment_collected">تم تحصيل دفعة مالية</option>
                      <option value="follow_up_needed">تحتاج متابعة قادمة</option>
                      <option value="customer_absent">العميل غير متواجد</option>
                      <option value="rejected">رفض / إلغاء من العميل</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
                      المبلغ المحصّل أثناء الزيارة ({currencyCode})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={checkoutAmount}
                      onChange={(e) => setCheckoutAmount(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
                      ربط بفاتورة مبيعات (اختياري)
                    </label>
                    <select
                      value={checkoutInvoiceId}
                      onChange={(e) => setCheckoutInvoiceId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">بدون ربط بفاتورة</option>
                      {recentSalesInvoices.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.invoice_number ?? inv.id.slice(0, 8)} — {formatMoney(inv.grand_total, currencyCode)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">تقرير وملاحظات الزيارة</label>
                    <textarea
                      rows={2}
                      value={checkoutNotes}
                      onChange={(e) => setCheckoutNotes(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-emerald-700 to-emerald-600 py-2.5 text-xs font-bold text-white shadow-sm hover:brightness-110"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>تسجيل الانصراف (Check-Out) وحفظ نتيجة الزيارة</span>
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  تسجيل وصول فوري لزيارة عميل (Check-In + Geofence Check)
                </h3>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">العميل المستهدف</label>
                    <select
                      value={checkinCustomerId}
                      onChange={(e) => setCheckinCustomerId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name_ar} {c.latitude != null ? "📍" : "(بدون GPS)"}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">الغرض من الزيارة</label>
                    <select
                      value={checkinPurpose}
                      onChange={(e) =>
                        setCheckinPurpose(
                          e.target.value as
                            | "sales_order"
                            | "collection"
                            | "merchandising"
                            | "support"
                            | "discovery"
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="sales_order">طلب مبيعات وعرض أسعار</option>
                      <option value="collection">تحصيل فواتير</option>
                      <option value="merchandising">ترتيب ومتابعة عرض البضاعة</option>
                      <option value="support">دعم وخدمة ما بعد البيع</option>
                      <option value="discovery">فتح عميل جديد</option>
                    </select>
                  </div>
                </div>

                {previewDistanceMeters != null ? (
                  <div
                    className={cn(
                      "rounded-xl border px-3.5 py-2.5 text-xs font-bold",
                      previewDistanceMeters <=
                        (selectedCustomerObj?.geofence_radius_override_m ?? settings.geofence_radius_meters)
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                    )}
                  >
                    المسافة المقدّرة إلى موقع العميل: {previewDistanceMeters} متر (الحد المسموح:{" "}
                    {selectedCustomerObj?.geofence_radius_override_m ?? settings.geofence_radius_meters} متر)
                  </div>
                ) : null}

                {!settings.require_gps_for_check_in ? (
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                    <input
                      type="number"
                      step="any"
                      placeholder="Latitude يدوي (اختياري)"
                      value={manualLat}
                      onChange={(e) => setManualLat(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      type="number"
                      step="any"
                      placeholder="Longitude يدوي (اختياري)"
                      value={manualLng}
                      onChange={(e) => setManualLng(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                ) : null}

                <input
                  type="text"
                  placeholder="سبب التجاوز (إذا كانت إشارة GPS ضعيفة — اختياري)"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />

                <button
                  type="button"
                  disabled={isPending || !selectedRep || !checkinCustomerId}
                  onClick={() => void handleVisitCheckIn()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-brand-700 via-brand-600 to-indigo-600 py-2.5 text-xs font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                >
                  <LocateFixed className="h-4 w-4" />
                  <span>تأكيد الوصول الآن والتحقق من النطاق الجغرافي (Check-In)</span>
                </button>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* TAB 3: Visits Schedule & Outcomes Report */}
      {tab === "visits" ? (
        <div className="space-y-6">
          <Card className="p-5">
            <CardHeader
              title="جدولة زيارة ميدانية لمندوب"
              subtitle="حدّد المندوب والعميل وتاريخ الزيارة وسيتم احتساب المسافة المسموحة تلقائيًا من إعدادات النطاق الجغرافي"
            />
            <form onSubmit={handlePlanVisit} className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-5">
              <select
                value={planRepId}
                onChange={(e) => setPlanRepId(e.target.value)}
                required
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر المندوب...</option>
                {reps.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.display_name_ar}
                  </option>
                ))}
              </select>
              <select
                value={planCustId}
                onChange={(e) => setPlanCustId(e.target.value)}
                required
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">اختر العميل...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_ar}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={planDate}
                onChange={(e) => setPlanDate(e.target.value)}
                required
                className="rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={planPurpose}
                onChange={(e) =>
                  setPlanPurpose(
                    e.target.value as
                      | "sales_order"
                      | "collection"
                      | "merchandising"
                      | "support"
                      | "discovery"
                  )
                }
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="sales_order">طلب مبيعات</option>
                <option value="collection">تحصيل</option>
                <option value="merchandising">متابعة بضاعة</option>
                <option value="support">دعم فني</option>
                <option value="discovery">عميل جديد</option>
              </select>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-xl bg-brand-700 px-4 py-2 font-bold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                + جدولة الزيارة
              </button>
              <input
                type="text"
                value={planNotes}
                onChange={(e) => setPlanNotes(e.target.value)}
                placeholder="ملاحظات الزيارة (اختياري)..."
                className="rounded-xl border border-slate-200 px-3 py-2 sm:col-span-5 dark:border-slate-700 dark:bg-slate-800"
              />
            </form>
          </Card>

          <Card>
            <CardHeader title="سجل الزيارات الميدانية والتحقق الجغرافي" />
            <DataTable
              rows={visits}
              columns={visitCols}
              getRowId={(r) => r.id}
              exportFilename="mk-erp-field-visits"
              emptyMessage="لا توجد زيارات ميدانية مسجلة بعد."
            />
          </Card>
        </div>
      ) : null}

      {/* TAB 4: Field Representatives Registry */}
      {tab === "reps" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {canManage ? (
            <Card className="p-5 xl:col-span-4">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {repFormId ? "تعديل بيانات المندوب" : "إضافة مندوب ميداني جديد"}
              </h3>
              <form onSubmit={handleSaveRep} className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-bold text-slate-500">الكود</label>
                    <input
                      type="text"
                      value={repCode}
                      onChange={(e) => setRepCode(e.target.value)}
                      placeholder="تلقائي أو REP-01"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-bold text-slate-500">الهدف اليومي</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={repTarget}
                      onChange={(e) => setRepTarget(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block font-bold text-slate-500">اسم المندوب بالعربية</label>
                  <input
                    type="text"
                    required
                    value={repName}
                    onChange={(e) => setRepName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-bold text-slate-500">الهاتف</label>
                    <input
                      type="text"
                      value={repPhone}
                      onChange={(e) => setRepPhone(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-bold text-slate-500">الفرع</label>
                    <select
                      value={repBranchId}
                      onChange={(e) => setRepBranchId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">كل الفروع</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name_ar || b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-bold text-slate-500">ربط بمستخدم النظام</label>
                    <select
                      value={repUserId}
                      onChange={(e) => setRepUserId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">بدون ربط</option>
                      {members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-bold text-slate-500">ربط بسجل الموظف HR</label>
                    <select
                      value={repEmpId}
                      onChange={(e) => setRepEmpId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="">بدون ربط</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.full_name_ar}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={repVehicle}
                    onChange={(e) =>
                      setRepVehicle(e.target.value as "car" | "motorcycle" | "van" | "foot")
                    }
                    className="rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="car">سيارة</option>
                    <option value="motorcycle">دراجة نارية</option>
                    <option value="van">فان توزيع</option>
                    <option value="foot">ميداني راجل</option>
                  </select>
                  <input
                    type="text"
                    placeholder="رقم اللوحة"
                    value={repPlate}
                    onChange={(e) => setRepPlate(e.target.value)}
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <input
                  type="text"
                  placeholder="النطاق / المنطقة المكلف بها"
                  value={repRegion}
                  onChange={(e) => setRepRegion(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  disabled={isPending}
                  className="w-full rounded-xl bg-gradient-to-l from-brand-700 to-brand-600 py-2.5 font-bold text-white"
                >
                  حفظ بيانات المندوب
                </button>
              </form>
            </Card>
          ) : null}

          <Card className={cn("p-5", canManage ? "xl:col-span-8" : "xl:col-span-12")}>
            <CardHeader title="دليل المناديب الميدانيين" />
            <div className="grid grid-cols-1 gap-3 pt-4 md:grid-cols-2">
              {reps.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-mono text-[10px] text-slate-400">{r.rep_code}</p>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {r.display_name_ar}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        {r.assigned_region_ar || "بدون منطقة"} · هدف يومي: {r.daily_visit_target} زيارة
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <Badge variant={r.is_active ? "emerald" : "slate"}>
                        {r.is_active ? "نشط" : "موقوف"}
                      </Badge>
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRepFormId(r.id);
                            setRepCode(r.rep_code);
                            setRepName(r.display_name_ar);
                            setRepPhone(r.phone ?? "");
                            setRepBranchId(r.branch_id ?? "");
                            setRepUserId(r.user_id ?? "");
                            setRepEmpId(r.employee_id ?? "");
                            setRepVehicle(r.vehicle_type);
                            setRepPlate(r.plate_number ?? "");
                            setRepRegion(r.assigned_region_ar ?? "");
                            setRepTarget(String(r.daily_visit_target));
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-brand-700 hover:border-brand-300 dark:border-slate-700 dark:bg-slate-900 dark:text-brand-300"
                        >
                          تعديل
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 5: Customer Geo-Pinning Manager */}
      {tab === "customers_geo" ? (
        <div className="space-y-6">
          {pinningCustomerId ? (
            <Card className="p-5">
              <form onSubmit={handleSaveCustomerManualGeo} className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-4">
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="Latitude"
                  value={pinLat}
                  onChange={(e) => setPinLat(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="Longitude"
                  value={pinLng}
                  onChange={(e) => setPinLng(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="number"
                  min={25}
                  max={10000}
                  placeholder={`نصف القطر م (الافتراضي ${settings.geofence_radius_meters})`}
                  value={pinRadiusOverride}
                  onChange={(e) => setPinRadiusOverride(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
                <div className="flex gap-2">
                  <button type="submit" disabled={isPending} className="flex-1 rounded-xl bg-brand-700 py-2 font-bold text-white">
                    حفظ الإحداثيات
                  </button>
                  <button type="button" onClick={() => setPinningCustomerId("")} className="rounded-xl border border-slate-200 px-3">
                    إلغاء
                  </button>
                </div>
              </form>
            </Card>
          ) : null}

          <Card className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  تثبيت المواقع الجغرافية للعملاء (Customer Geo-Pins)
                </h3>
                <p className="text-xs text-slate-500">
                  ثبّت إحداثيات العميل لقياس مسافة المندوب الفعلية وتطبيق النطاق الجغرافي عند تسجيل الوصول
                </p>
              </div>
              <input
                type="text"
                value={custGeoSearch}
                onChange={(e) => setCustGeoSearch(e.target.value)}
                placeholder="بحث بالاسم أو الكود..."
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {customers
                .filter((c) => {
                  const q = custGeoSearch.trim().toLowerCase();
                  return (
                    !q ||
                    c.name_ar.toLowerCase().includes(q) ||
                    c.code.toLowerCase().includes(q)
                  );
                })
                .map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">
                        {c.name_ar}{" "}
                        <span className="font-mono text-[10px] text-slate-400">({c.code})</span>
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {c.latitude != null && c.longitude != null
                          ? `📍 ${c.latitude}, ${c.longitude}${
                              c.geofence_radius_override_m
                                ? ` · نطاق مخصص: ${c.geofence_radius_override_m}م`
                                : ""
                            }`
                          : "لم يُثبّت موقع GPS بعد"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {c.latitude != null && c.longitude != null ? (
                        <a
                          href={`https://www.google.com/maps?q=${c.latitude},${c.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                        >
                          خريطة ↗
                        </a>
                      ) : null}
                      {canManage ? (
                        <>
                          <button
                            type="button"
                            disabled={capturingGps || isPending}
                            onClick={() => void handlePinCustomerFromGps(c.id)}
                            className="rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                          >
                            تثبيت موقعي الحالي (GPS)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPinningCustomerId(c.id);
                              setPinLat(c.latitude != null ? String(c.latitude) : "30.0444");
                              setPinLng(c.longitude != null ? String(c.longitude) : "31.2357");
                              setPinRadiusOverride(
                                c.geofence_radius_override_m != null
                                  ? String(c.geofence_radius_override_m)
                                  : ""
                              );
                            }}
                            className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-1.5 font-bold text-brand-700"
                          >
                            إدخال يدوي
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 6: Field Tracking & Geofence Settings */}
      {tab === "settings" ? (
        <Card className="p-6">
          <CardHeader
            title="إعدادات تتبع مواقع المناديب وسياسة النطاق الجغرافي (Field Tracking Policy)"
            subtitle="تحكم مركزي كامل في متطلبات الـ GPS، قطر النطاق المسموح، فترات التحديث، وساعات الدوام والخصوصية"
            action={<Badge variant="brand"><ShieldCheck className="me-1 inline h-3.5 w-3.5" />RLS Enforced</Badge>}
          />

          <form onSubmit={handleSaveSettings} className="mt-5 grid grid-cols-1 gap-5 text-xs md:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                سياسات الـ GPS والتحقق الجغرافي
              </p>
              <label className="flex items-center justify-between font-semibold">
                <span>تفعيل نظام تتبع مواقع المناديب (Live Tracking)</span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={settings.is_tracking_enabled}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, is_tracking_enabled: e.target.checked }))
                  }
                />
              </label>
              <label className="flex items-center justify-between font-semibold">
                <span>إلزام توفر GPS حقيقي عند تسجيل زيارة عميل</span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={settings.require_gps_for_check_in}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, require_gps_for_check_in: e.target.checked }))
                  }
                />
              </label>
              <label className="flex items-center justify-between font-semibold">
                <span>منع تسجيل الزيارة إذا كان المندوب خارج النطاق المسموح</span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={settings.block_out_of_range_check_in}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, block_out_of_range_check_in: e.target.checked }))
                  }
                />
              </label>
              <label className="flex items-center justify-between font-semibold">
                <span>توليد تنبيه حرج تلقائيًا عند تسجيل زيارة خارج النطاق</span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={settings.auto_alert_on_geofence_breach}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, auto_alert_on_geofence_breach: e.target.checked }))
                  }
                />
              </label>
              <label className="flex items-center justify-between font-semibold">
                <span>التتبع فقط أثناء الوردية النشطة (حماية الخصوصية)</span>
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={settings.track_only_during_shift}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, track_only_during_shift: e.target.checked }))
                  }
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
                  نطاق السياج الجغرافي (متر)
                </label>
                <input
                  type="number"
                  min={25}
                  max={10000}
                  disabled={!canManage}
                  value={settings.geofence_radius_meters}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      geofence_radius_meters: Number(e.target.value || 250),
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
                  أقصى هامش خطأ مقبول للـ GPS (متر)
                </label>
                <input
                  type="number"
                  min={10}
                  max={2000}
                  disabled={!canManage}
                  value={settings.max_acceptable_accuracy_meters}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      max_acceptable_accuracy_meters: Number(e.target.value || 150),
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
                  فاصل البث الحي (ثانية)
                </label>
                <input
                  type="number"
                  min={15}
                  max={900}
                  disabled={!canManage}
                  value={settings.ping_interval_seconds}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      ping_interval_seconds: Number(e.target.value || 60),
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
                  اعتبار المندوب منقطعًا بعد (دقيقة)
                </label>
                <input
                  type="number"
                  min={5}
                  max={720}
                  disabled={!canManage}
                  value={settings.stale_offline_minutes}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      stale_offline_minutes: Number(e.target.value || 30),
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">بداية الدوام الميداني</label>
                <input
                  type="time"
                  disabled={!canManage}
                  value={settings.workday_start_time}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, workday_start_time: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">نهاية الدوام الميداني</label>
                <input
                  type="time"
                  disabled={!canManage}
                  value={settings.workday_end_time}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, workday_end_time: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">
                  مدة الاحتفاظ بسجل نقاط التتبع (يوم)
                </label>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  disabled={!canManage}
                  value={settings.retain_ping_history_days}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      retain_ping_history_days: Number(e.target.value || 90),
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            </div>

            {canManage ? (
              <div className="flex justify-end md:col-span-2">
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-gradient-to-l from-brand-700 to-brand-600 px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                >
                  حفظ إعدادات تتبع المناديب
                </button>
              </div>
            ) : null}
          </form>
        </Card>
      ) : null}
    </div>
  );
}
