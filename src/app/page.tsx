"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseConfig } from "@/lib/supabase/config";

type TripStatus = "Не назначен" | "Назначен" | "Загрузка" | "В пути" | "На границе" | "Таможня" | "Разгрузка" | "Задержка" | "Доставлен" | "Отменён";
const tripStatuses: TripStatus[] = ["Не назначен", "Назначен", "Загрузка", "В пути", "На границе", "Таможня", "Разгрузка", "Задержка", "Доставлен", "Отменён"];
type TripDocument = { id: string; name: string; type: string; size: number; uploadedAt: string; storagePath?: string };
type Trip = {
  id: string;
  cargo: string;
  from: string;
  to: string;
  driver: string;
  truck: string;
  status: TripStatus;
  eta: string;
  priority: "Обычный" | "Высокий";
  customer: string;
  pickup: string;
  truckType: string;
  documentMissing: boolean;
  lastUpdateMinutes: number;
  demoCheckpoint: string;
  estimate?: { distanceKm: number; fuelLitersPer100Km: number; fuelPricePerLiter: number; tolls: number; driverPay: number; commissionPercent?: number; currency?: string; fuelPriceCheckedAt?: string; fuelType?: string };
  roadDistanceKm?: number;
  routeDurationMinutes?: number;
  routeUpdatedAt?: string;
  cargoWeightTons?: number;
  cargoVolumeM3?: number;
  deliveryDate?: string;
  price?: number;
  priceCurrency?: string;
  notes?: string;
  intermediateStops?: string[];
  documents?: TripDocument[];
  dbOrderId?: string;
  dbTripId?: string;
  driverId?: string;
  truckId?: string;
};
type Activity = { id: string; text: string; at: string; tripId?: string };
type DesignTheme = "atlas" | "night" | "signal";
type LocalDriver = { id:string; name:string; phone:string; license:string };
type LocalTruck = { id:string; name:string; type:string; capacityTons:number; mileage:number; maintenanceDue:string };
type CloudNotification = {id:string;title:string;message:string;type:string;trip_id:string|null;read_at:string|null;created_at:string};
type CloudTruck = {id:string;number:string;brand:string|null;model:string|null;type:string;status:string;capacity_tons:number|null;volume_m3:number|null};

function truckLabel(truck: Pick<CloudTruck,"brand"|"model"|"number">) {
  const vehicleName = [truck.brand, truck.model].filter((part): part is string => Boolean(part?.trim())).join(" ") || "Машина";
  return `${vehicleName} · ${truck.number}`;
}

function estimateTripTotal(trip: Trip): number {
  const estimate = trip.estimate;
  if (!estimate) return 0;
  const fuelCost = (trip.roadDistanceKm ?? estimate.distanceKm) * estimate.fuelLitersPer100Km / 100 * estimate.fuelPricePerLiter;
  const subtotal = fuelCost + estimate.tolls + estimate.driverPay;
  return subtotal * (1 + (estimate.commissionPercent ?? 0) / 100);
}

function normalizeTruckType(type: string): string {
  return ({Tent:"Тент",Refrigerator:"Рефрижератор",Tanker:"Цистерна",Flatbed:"Платформа",Container:"Контейнер"} as Record<string,string>)[type]??type;
}

const seedTrips: Trip[] = [
  { id: "#1024", cargo: "Электроника", from: "Алматы", to: "Ташкент", driver: "Тимур Каримов", truck: "Volvo FH · 01 A 123 BC", status: "В пути", eta: "14:30", priority: "Высокий", customer: "Silk Road Trade", pickup: "Сегодня", truckType: "Тент", documentMissing: true, lastUpdateMinutes: 38, demoCheckpoint: "Шымкент · учебная точка" },
  { id: "#1025", cargo: "Продукты", from: "Шымкент", to: "Ташкент", driver: "Бекзод Алиев", truck: "MAN TGX · 01 B 458 CD", status: "Загрузка", eta: "Сегодня", priority: "Обычный", customer: "Fresh Market", pickup: "Сегодня", truckType: "Рефрижератор", documentMissing: false, lastUpdateMinutes: 13, demoCheckpoint: "Шымкент · точка загрузки" },
  { id: "#1026", cargo: "Мебель", from: "Ташкент", to: "Бишкек", driver: "Азизбек Турсунов", truck: "DAF XF · 01 C 772 EF", status: "Задержка", eta: "+ 3 ч", priority: "Высокий", customer: "Дом и уют", pickup: "Вчера", truckType: "Тент", documentMissing: false, lastUpdateMinutes: 12, demoCheckpoint: "Ташкент · учебная отметка" },
  { id: "#1027", cargo: "Стройматериалы", from: "Бишкек", to: "Алматы", driver: "Рустам Саидов", truck: "Mercedes Actros · 01 D 306 GH", status: "В пути", eta: "18:10", priority: "Обычный", customer: "СтройПоставка", pickup: "Сегодня", truckType: "Тент", documentMissing: false, lastUpdateMinutes: 96, demoCheckpoint: "Кордой · учебная точка" },
  { id: "#1028", cargo: "Текстиль", from: "Ташкент", to: "Шымкент", driver: "Не назначен", truck: "Не назначена", status: "Не назначен", eta: "Завтра", priority: "Обычный", customer: "Textile Group", pickup: "Завтра", truckType: "Тент", documentMissing: false, lastUpdateMinutes: 5, demoCheckpoint: "Нет координаты — машина не назначена" },
];
const sampleRoutes = [
  ["Алматы", "Ташкент"], ["Шымкент", "Ташкент"], ["Ташкент", "Бишкек"],
  ["Бишкек", "Алматы"], ["Ташкент", "Алматы"], ["Алматы", "Бишкек"],
];
const sampleCargo = ["Бытовая техника", "Упаковка", "Одежда", "Запчасти", "Продукты", "Мебель"];
const sampleDrivers = ["Тимур Каримов", "Бекзод Алиев", "Азизбек Турсунов", "Рустам Саидов", "Свободный водитель"];
const sampleTrucks = ["Volvo FH · 01 A 123 BC", "MAN TGX · 01 B 458 CD", "DAF XF · 01 C 772 EF", "Mercedes Actros · 01 D 306 GH"];
const demoAssignableDrivers = ["Марат Садыков", "Айбек Нурланов", "Данияр Омаров", "Саида Ахметова"];
const demoAssignableTrucks = [
  { name: "Scania R450 · 01 K 721 MN", type: "Тент", capacityTons: 20 },
  { name: "Iveco S-Way · 01 K 650 AB", type: "Рефрижератор", capacityTons: 18 },
  { name: "DAF CF · 01 K 890 PQ", type: "Контейнер", capacityTons: 24 },
  { name: "КамАЗ 5490 · 01 K 111 QZ", type: "Цистерна", capacityTons: 15 },
];
const sampleStatuses: TripStatus[] = ["В пути", "В пути", "Загрузка", "В пути", "Не назначен", "Задержка"];
const additionalTrips: Trip[] = Array.from({ length: 19 }, (_, index) => {
  const [from, to] = sampleRoutes[index % sampleRoutes.length];
  const status = sampleStatuses[index % sampleStatuses.length];
  return {
    id: `#${1029 + index}`, cargo: sampleCargo[index % sampleCargo.length], from, to,
    driver: status === "Не назначен" ? "Не назначен" : sampleDrivers[index % 4],
    truck: status === "Не назначен" ? "Не назначена" : sampleTrucks[index % sampleTrucks.length],
    status,
    eta: status === "Задержка" ? "+ 1 ч" : `${10 + (index % 9)}:${index % 2 ? "30" : "00"}`,
    priority: index % 5 === 0 ? "Высокий" : "Обычный",
    customer: ["Silk Road Trade", "Fresh Market", "Дом и уют"][index % 3],
    pickup: index % 2 ? "Сегодня" : "Завтра",
    truckType: "Тент",
    documentMissing: index === 4,
    lastUpdateMinutes: index === 7 ? 112 : 9 + (index % 5) * 7,
    demoCheckpoint: status === "Не назначен" ? "Нет координаты — машина не назначена" : `${from} · учебная точка`,
  };
});
const initialTrips: Trip[] = [...seedTrips, ...additionalTrips];

function openDocumentStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("dispatrix-local-documents", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function saveLocalDocument(id: string, file: File) {
  const db = await openDocumentStore();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction("files", "readwrite").objectStore("files").put(file, id);
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
  });
  db.close();
}

async function downloadLocalDocument(id: string, name: string) {
  const db = await openDocumentStore();
  const file = await new Promise<Blob | undefined>((resolve, reject) => {
    const request = db.transaction("files", "readonly").objectStore("files").get(id);
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  db.close();
  if (!file) return;
  const url = URL.createObjectURL(file); const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
}

const navigation = [
  ["Обзор", "▦"], ["Заказы", "▤"], ["Перевозки", "⇄"], ["Водители", "♙"],
  ["Автопарк", "▰"], ["Карта", "⌖"], ["Документы", "▧"], ["Расчёт цены", "₸"], ["Аналитика", "▥"],
] as const;

function BrandMark() {
  return <div className="brand-mark" aria-hidden="true"><span /><span /><span /></div>;
}

function Icon({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`icon ${className}`} aria-hidden="true">{children}</span>;
}

const routingBaseUrl = (process.env.NEXT_PUBLIC_ROUTING_BASE_URL || "https://router.project-osrm.org").replace(/\/$/, "");

const cityCoordinates: Record<string, [number, number]> = {
  "Алматы": [76.8512,43.2220], "Астана": [71.4304,51.1694], "Шымкент": [69.5901,42.3417], "Тараз": [71.3656,42.9000], "Туркестан": [68.2518,43.3019],
  "Ташкент": [69.2401,41.2995], "Самарканд": [66.9597,39.6542], "Бухара": [64.4286,39.7747], "Андижан": [72.3442,40.7821],
  "Бишкек": [74.5698,42.8746], "Ош": [72.7985,40.5139], "Душанбе": [68.7864,38.5598],
};

type CostPlannerProps = { trips: Trip[]; onSave: (tripId: string, estimate: NonNullable<Trip["estimate"]>, route?: { distanceKm: number; durationMinutes: number; updatedAt: string }) => void | Promise<void>; initialTripId?: string };
function CostPlanner({ trips, onSave, initialTripId }: CostPlannerProps) {
  const [tripId, setTripId] = useState(initialTripId ?? trips[0]?.id ?? "");
  const selectedTrip = trips.find((trip) => trip.id === tripId) ?? trips[0];
  const [distance, setDistance] = useState("");
  const [consumption, setConsumption] = useState("30");
  const [fuelPrice, setFuelPrice] = useState("");
  const [fuelType, setFuelType] = useState("ДТ");
  const [fuelPriceCheckedAt, setFuelPriceCheckedAt] = useState("");
  const [tolls, setTolls] = useState("");
  const [carrier, setCarrier] = useState("");
  const [commission, setCommission] = useState("0");
  const [currency, setCurrency] = useState("KZT");
  const [routeBusy, setRouteBusy] = useState(false);
  const lastRequestAt = useRef(0);
  const [routeMessage, setRouteMessage] = useState("");
  useEffect(() => { if (initialTripId) setTripId(initialTripId); }, [initialTripId]);
  useEffect(() => {
    if (!selectedTrip) return;
    setDistance(selectedTrip.roadDistanceKm ? String(selectedTrip.roadDistanceKm) : "");
    setConsumption(selectedTrip.estimate?.fuelLitersPer100Km ? String(selectedTrip.estimate.fuelLitersPer100Km) : "30");
    setFuelPrice(selectedTrip.estimate?.fuelPricePerLiter ? String(selectedTrip.estimate.fuelPricePerLiter) : "");
    setFuelPriceCheckedAt(selectedTrip.estimate?.fuelPriceCheckedAt ?? "");
    setFuelType(selectedTrip.estimate?.fuelType ?? "ДТ");
    setTolls(selectedTrip.estimate ? String(selectedTrip.estimate.tolls) : "");
    setCarrier(selectedTrip.estimate?.driverPay ? String(selectedTrip.estimate.driverPay) : "");
    setCommission(selectedTrip.estimate?.commissionPercent ? String(selectedTrip.estimate.commissionPercent) : "0");
    setCurrency(selectedTrip.estimate?.currency ?? "KZT");
  }, [tripId, selectedTrip?.id]);
  const km = Number(distance) || 0;
  const fuelCost = km * (Number(consumption) || 0) / 100 * (Number(fuelPrice) || 0);
  const subtotal = fuelCost + (Number(tolls) || 0) + (Number(carrier) || 0);
  const commissionCost = subtotal * (Number(commission) || 0) / 100;
  const total = subtotal + commissionCost;
  const ready = km > 0 && Number(fuelPrice) > 0 && tolls !== "" && carrier !== "";
  async function getRoadRoute() {
    if (!selectedTrip) return;
    const from = cityCoordinates[selectedTrip.from.trim()];
    const to = cityCoordinates[selectedTrip.to.trim()];
    if (!from || !to) { setRouteMessage("Для автоматического маршрута пока поддержаны города из списка ниже. Введи расстояние вручную, если города другие."); return; }
    setRouteBusy(true); setRouteMessage("Запрашиваю учебный маршрут OSM…");
    try {
      const waitMs = Math.max(0, 1100 - (Date.now() - lastRequestAt.current));
      if (waitMs) await new Promise((resolve) => window.setTimeout(resolve, waitMs));
      lastRequestAt.current = Date.now();
      const url = routingBaseUrl + "/route/v1/driving/" + from[0] + "," + from[1] + ";" + to[0] + "," + to[1] + "?overview=false&alternatives=false&steps=false";
      const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error("Сервис маршрута временно недоступен");
      const result = await response.json();
      if (result.code !== "Ok" || !result.routes?.[0]) throw new Error("Маршрут не найден по этим городам");
      const route = result.routes[0]; const routeKm = Math.round(route.distance / 100) / 10; const durationMinutes = Math.round(route.duration / 60); const updatedAt = new Date().toISOString();
      setDistance(String(routeKm)); setRouteMessage("Маршрут рассчитан: около " + routeKm.toLocaleString("ru-RU") + " км и " + Math.round(durationMinutes / 60) + " ч по дорожному графу.");
      await onSave(selectedTrip.id, { distanceKm: routeKm, fuelLitersPer100Km: Number(consumption) || 30, fuelPricePerLiter: Number(fuelPrice) || 0, tolls: Number(tolls) || 0, driverPay: Number(carrier) || 0, commissionPercent: Number(commission) || 0, currency, fuelPriceCheckedAt, fuelType }, { distanceKm: routeKm, durationMinutes, updatedAt });
    } catch (error) { setRouteMessage(error instanceof Error ? error.message + ". Можно ввести проверенную дистанцию вручную." : "Не удалось получить маршрут."); }
    finally { setRouteBusy(false); }
  }
  async function saveEstimate() {
    if (!selectedTrip || !ready) return;
    await onSave(selectedTrip.id, { distanceKm: km, fuelLitersPer100Km: Number(consumption) || 0, fuelPricePerLiter: Number(fuelPrice) || 0, tolls: Number(tolls) || 0, driverPay: Number(carrier) || 0, commissionPercent: Number(commission) || 0, currency, fuelPriceCheckedAt, fuelType });
    setRouteMessage("Расчёт сохранён в карточке заказа " + selectedTrip.id + ". Цена топлива введена вручную.");
  }
  return <><div className="cost-route-controls"><label>Заказ<select value={selectedTrip?.id ?? ""} onChange={(event) => setTripId(event.target.value)}>{trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.id} · {trip.from} → {trip.to} · {trip.cargo}</option>)}</select></label><button className="primary-button" disabled={routeBusy || !selectedTrip} onClick={getRoadRoute}>{routeBusy ? "Считаю маршрут…" : "⌖ Рассчитать дорожный путь"}</button>{selectedTrip?.routeUpdatedAt && <span className="route-updated">Маршрут обновлён {new Date(selectedTrip.routeUpdatedAt).toLocaleString("ru-RU")}</span>}</div><div className="cost-inputs"><label>Дистанция, км<input type="number" min="0" value={distance} onChange={(event) => setDistance(event.target.value)} placeholder="Рассчитать или ввести" /></label><label>Расход, л / 100 км<input type="number" min="0" step="0.1" value={consumption} onChange={(event) => setConsumption(event.target.value)} /></label><label>Тип топлива<select value={fuelType} onChange={(event) => setFuelType(event.target.value)}><option>ДТ</option><option>АИ-92</option><option>АИ-95</option></select></label><label>Топливо, цена за литр<input type="number" min="0" step="0.01" value={fuelPrice} onChange={(event) => setFuelPrice(event.target.value)} placeholder="Введи текущую цену" /></label><label>Дата проверки цены<input type="date" value={fuelPriceCheckedAt} onChange={(event) => setFuelPriceCheckedAt(event.target.value)} /></label><label>Платные дороги<input type="number" min="0" value={tolls} onChange={(event) => setTolls(event.target.value)} placeholder="Введи сумму или 0" /></label><label>Оплата перевозчику<input type="number" min="0" value={carrier} onChange={(event) => setCarrier(event.target.value)} placeholder="Введи сумму" /></label><label>Комиссия платформы, %<input type="number" min="0" max="100" step="0.1" value={commission} onChange={(event) => setCommission(event.target.value)} /></label><label>Валюта расчёта<select value={currency} onChange={(event) => setCurrency(event.target.value)}><option>KZT</option><option>UZS</option><option>KGS</option><option>TJS</option></select></label></div><div className="cost-result"><span>Топливо<strong>{ready ? fuelCost.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " " + currency : "—"}</strong></span><span>Платные дороги + перевозчик<strong>{ready ? ((Number(tolls)||0)+(Number(carrier)||0)).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " " + currency : "—"}</strong></span><span>Платформа<strong>{ready ? commissionCost.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " " + currency : "—"}</strong></span><span>Оценка заказа<strong>{ready ? total.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " " + currency : km <= 0 ? "Сначала рассчитай км" : Number(fuelPrice) <= 0 ? "Введи цену топлива" : "Укажи дороги и оплату"}</strong></span></div>{routeMessage && <p className="route-message" role="status">{routeMessage}</p>}<div className="cost-source-note"><b>Что автоматизировано:</b> для городов из справочника дорожное расстояние запрашивается у OSRM на основе © OpenStreetMap contributors. <b>Что пока вводится вручную:</b> цена топлива на конкретной АЗС и тарифы дорог/перевозчика — единого проверенного бесплатного потока актуальных цен по странам региона я не нашёл, поэтому приложение не подменяет их догадкой.</div><div className="cost-source-note">Публичный демонстрационный сервер OSRM предназначен для разумного некоммерческого использования: без SLA, с ограничением частоты запросов, может быть отключён. Он не учитывает пробки, весовые ограничения грузовиков, границы и таможенные очереди. Перед коммерческой публикацией подключи договорной маршрутный источник или собственный сервер. Проверь маршрут и тариф перед предложением цены.</div><button className="secondary-action save-estimate" disabled={!ready} onClick={saveEstimate}>Сохранить расчёт в заказ</button></>;
}

function RouteMap({ trips, onSelectTrip }: { trips:Trip[]; onSelectTrip:(trip:Trip)=>void }) {
  const activeTrips=trips.filter((trip)=>trip.status!=="Не назначен"&&!['Доставлен','Отменён'].includes(trip.status)&&cityCoordinates[trip.from.trim()]&&cityCoordinates[trip.to.trim()]);
  const point=(city:string)=>{const [longitude,latitude]=cityCoordinates[city.trim()];return {x:Math.max(30,Math.min(630,60+(longitude-64)*30)),y:Math.max(25,Math.min(280,22+(54-latitude)*16))};};
  return (
    <div className="map-canvas" aria-label="Схема маршрутов Центральной Азии">
      <div className="map-grid" />
      <svg className="map-drawing" viewBox="0 0 660 310" preserveAspectRatio="xMidYMid slice" role="group" aria-label="Кликабельные демо-маршруты">
        <path className="map-river" d="M-10 220 C80 155 92 240 165 180 S260 128 322 165 425 191 489 113 590 101 680 42" />
        <path className="map-road" d="M65 225 C144 205 172 165 244 174 S350 204 402 139 493 104 578 72" />
        <path className="map-road secondary" d="M242 174 C253 114 293 86 354 91 S455 60 496 35" />
        <circle className="map-node" cx="65" cy="225" r="5" /><circle className="map-node" cx="244" cy="174" r="5" />
        <circle className="map-node active" cx="402" cy="139" r="5" /><circle className="map-node" cx="578" cy="72" r="5" />
        <text x="42" y="251">Ташкент</text><text x="216" y="201">Шымкент</text><text x="382" y="164">Бишкек</text><text x="553" y="99">Алматы</text>
        {activeTrips.map((trip,index)=>{const a=point(trip.from),b=point(trip.to),cx=(a.x+b.x)/2,cy=(a.y+b.y)/2-22;const d=`M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`;return <g key={trip.id} className="map-trip-hit" role="button" tabIndex={0} aria-label={`Открыть ${trip.id}: ${trip.from} — ${trip.to}, ${trip.status}`} onClick={()=>onSelectTrip(trip)} onKeyDown={(event)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();onSelectTrip(trip);}}}><title>{trip.id} · {trip.driver} · {trip.status} · условная позиция</title><path className="map-route" d={d} /><circle className="map-node" cx={a.x} cy={a.y} r="5"/><circle className="map-node" cx={b.x} cy={b.y} r="5"/><g className="truck-marker" transform={`translate(${cx-12} ${cy-10})`}><rect width="24" height="17" rx="5"/><text x="5" y="12">↗</text></g></g>;})}
      </svg>
      <div className="map-overlay"><span className="live-dot" /> СХЕМА <span className="overlay-separator">·</span> {activeTrips.length} условных рейсов</div>
      <span className="map-expand" aria-label="Демо-схема">DEMO</span>
    </div>
  );
}

export default function Home() {
  const [trips, setTrips] = useState<Trip[]>(hasSupabaseConfig ? [] : initialTrips);
  const [cloudMode, setCloudMode] = useState(false);
  const [companyId, setCompanyId] = useState("");
  const [workspaceName, setWorkspaceName] = useState("Central Asia Logistics");
  const [accountLabel,setAccountLabel]=useState("Демо-диспетчер");
  const [accountRole,setAccountRole]=useState("Демо-пользователь");
  const [cloudDrivers, setCloudDrivers] = useState<{id:string;name:string;phone:string|null;status:string;rating:number|null;completed_trips:number}[]>([]);
  const [cloudTrucks, setCloudTrucks] = useState<CloudTruck[]>([]);
  const [cloudLoadError, setCloudLoadError] = useState("");
  const [cloudNotifications, setCloudNotifications] = useState<CloudNotification[]>([]);
  const [cloudTripEvents,setCloudTripEvents]=useState<Record<string,Activity[]>>({});
  const [localDrivers, setLocalDrivers] = useState<LocalDriver[]>([]);
  const [localTrucks, setLocalTrucks] = useState<LocalTruck[]>([]);
  const [activeNav, setActiveNav] = useState("Обзор");
  const [query, setQuery] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState("");
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const notificationRootRef = useRef<HTMLDivElement>(null);
  const [design, setDesign] = useState<DesignTheme>("atlas");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [handledIds, setHandledIds] = useState<string[]>([]);
  const [resolvedIds, setResolvedIds] = useState<string[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [costFocusTripId, setCostFocusTripId] = useState<string | undefined>();
  const [assignmentTripId, setAssignmentTripId] = useState<string | null>(null);
  const [showAddDriver, setShowAddDriver] = useState(false);
  const [showAddTruck, setShowAddTruck] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);

  useEffect(() => {
    if (!hasSupabaseConfig) return;
    let active = true;
    async function loadCompanyWorkspace() {
      try {
        const supabase = createClient();
        const membership = await supabase.from("company_memberships").select("company_id,display_name,role").limit(1).maybeSingle();
        if (membership.error) throw membership.error;
        if (!membership.data) { window.location.assign("/setup"); return; }
        const tenantId = membership.data.company_id;
        const [companyResult, ordersResult, tripsResult, driversResult, trucksResult, documentsResult, notificationsResult, estimatesResult] = await Promise.all([
          supabase.from("companies").select("id,name,currency").eq("id", tenantId).single(),
          supabase.from("orders").select("*").eq("company_id", tenantId).order("created_at", { ascending: false }),
          supabase.from("trips").select("*").eq("company_id", tenantId).order("updated_at", { ascending: false }),
          supabase.from("drivers").select("*").eq("company_id", tenantId).order("name"),
          supabase.from("trucks").select("*").eq("company_id", tenantId).order("number"),
          supabase.from("documents").select("*").eq("company_id", tenantId).order("created_at", { ascending: false }),
          supabase.from("notifications").select("id,title,message,type,trip_id,read_at,created_at").eq("company_id",tenantId).order("created_at",{ascending:false}).limit(50),
          supabase.from("cost_estimates").select("*").eq("company_id",tenantId),
        ]);
        for (const result of [companyResult, ordersResult, tripsResult, driversResult, trucksResult, documentsResult, notificationsResult, estimatesResult]) if (result.error) throw result.error;
        if (!companyResult.data) throw new Error("Компания не найдена. Проверь членство в рабочем пространстве.");
        if (!active) return;
        const drivers = (driversResult.data ?? []) as typeof cloudDrivers;
        const trucks = ((trucksResult.data ?? []) as typeof cloudTrucks).map((truck)=>({...truck,type:normalizeTruckType(truck.type)}));
        const tripByOrder = new Map((tripsResult.data ?? []).map((trip) => [trip.order_id, trip]));
        const estimateByOrder = new Map((estimatesResult.data??[]).map((estimate)=>[estimate.order_id,estimate]));
        const statuses: Record<string, TripStatus> = { new:"Не назначен", assigned:"Назначен", loading:"Загрузка", in_transit:"В пути", border:"На границе", customs:"Таможня", unloading:"Разгрузка", delivered:"Доставлен", delayed:"Задержка", cancelled:"Отменён" };
        const loadedTrips: Trip[] = (ordersResult.data ?? []).map((order) => {
          const trip = tripByOrder.get(order.id);
          const savedEstimate=estimateByOrder.get(order.id);
          const driver = drivers.find((item) => item.id === trip?.driver_id);
          const truck = trucks.find((item) => item.id === trip?.truck_id);
          const orderDocs = (documentsResult.data ?? []).filter((doc) => doc.order_id === order.id).map((doc) => ({ id:doc.id,name:doc.file_name,type:doc.content_type,size:0,storagePath:doc.file_path,uploadedAt:new Date(doc.created_at).toLocaleString("ru-RU") }));
          return {
            id:`#${order.id.slice(0,8).toUpperCase()}`, dbOrderId:order.id, dbTripId:trip?.id,
            cargo:order.cargo, from:order.pickup_location, to:order.delivery_location,
            driver:driver?.name ?? "Не назначен", driverId:driver?.id, truck:truck ? truckLabel(truck) : "Не назначена", truckId:truck?.id,
            status:statuses[trip?.status ?? order.status] ?? "Не назначен", eta:trip?.eta ? new Date(trip.eta).toLocaleString("ru-RU",{hour:"2-digit",minute:"2-digit"}) : "Не задано",
            priority:order.priority === "normal" ? "Обычный" : "Высокий", customer:order.customer_name || "Клиент не указан",
            pickup:order.pickup_date ? new Date(order.pickup_date).toLocaleDateString("ru-RU") : "Не задано", truckType:normalizeTruckType(order.truck_type),
            documentMissing:orderDocs.length === 0, lastUpdateMinutes:trip?.location_updated_at ? Math.max(0,Math.round((Date.now()-new Date(trip.location_updated_at).getTime())/60000)) : 999,
            demoCheckpoint:trip?.current_location ?? "Координаты не переданы", cargoWeightTons:order.weight_kg ? Number(order.weight_kg)/1000 : 0,
            cargoVolumeM3:Number(order.volume_m3)||0, deliveryDate:order.delivery_date ?? "", price:Number(order.price_amount)||0, notes:order.notes,
            priceCurrency:order.currency,
            intermediateStops:order.intermediate_stops ?? [], documents:orderDocs,
            estimate:savedEstimate?{distanceKm:Number(savedEstimate.distance_km),fuelLitersPer100Km:Number(savedEstimate.fuel_liters_per_100_km),fuelPricePerLiter:Number(savedEstimate.fuel_price_per_liter),tolls:Number(savedEstimate.tolls),driverPay:Number(savedEstimate.driver_pay),commissionPercent:Number(savedEstimate.commission_percent),currency:savedEstimate.currency,fuelPriceCheckedAt:savedEstimate.fuel_price_checked_at??"",fuelType:savedEstimate.fuel_type}:undefined,
            roadDistanceKm:savedEstimate?Number(savedEstimate.distance_km):undefined,routeDurationMinutes:savedEstimate?.route_duration_minutes??undefined,routeUpdatedAt:savedEstimate?.route_updated_at??undefined,
          };
        });
        const {data:{user}}=await supabase.auth.getUser();
        setCompanyId(tenantId); setWorkspaceName(companyResult.data.name); setAccountLabel(user?.email??membership.data.display_name??"Пользователь"); setAccountRole(membership.data.role); setCloudDrivers(drivers); setCloudTrucks(trucks); setTrips(loadedTrips); setCloudNotifications((notificationsResult.data??[]) as CloudNotification[]); setCloudMode(true);
        setNotice(`Загружены данные компании «${companyResult.data.name}» из общей базы.`);
      } catch (cause) {
        if (active) setCloudLoadError(cause instanceof Error ? cause.message : "Не удалось загрузить данные компании.");
      }
    }
    void loadCompanyWorkspace();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (hasSupabaseConfig) return;
    try {
      const saved = localStorage.getItem("dispatrix-demo-v2");
      if (saved) {
        const parsed = JSON.parse(saved) as { trips?: Trip[]; handledIds?: string[]; resolvedIds?: string[]; activity?: Activity[]; design?: DesignTheme; readNotificationIds?: string[]; localDrivers?: LocalDriver[]; localTrucks?: LocalTruck[] };
        if (Array.isArray(parsed.trips)) setTrips(parsed.trips.map((trip) => ({ ...trip, demoCheckpoint: trip.demoCheckpoint ?? "Нет демо-позиции" })));
        if (Array.isArray(parsed.handledIds)) setHandledIds(parsed.handledIds);
        if (Array.isArray(parsed.resolvedIds)) setResolvedIds(parsed.resolvedIds);
        if (Array.isArray(parsed.activity)) setActivity(parsed.activity);
        if (Array.isArray(parsed.readNotificationIds)) setReadNotificationIds(parsed.readNotificationIds);
        if (Array.isArray(parsed.localDrivers)) setLocalDrivers(parsed.localDrivers);
        if (Array.isArray(parsed.localTrucks)) setLocalTrucks(parsed.localTrucks);
        if (parsed.design === "atlas" || parsed.design === "night" || parsed.design === "signal") setDesign(parsed.design);
      }
    } catch { /* Ignore invalid local demo data and keep the sample set. */ }
    setStorageReady(true);
  }, []);

  useEffect(() => {
    if (!storageReady || hasSupabaseConfig) return;
    localStorage.setItem("dispatrix-demo-v2", JSON.stringify({ trips, handledIds, resolvedIds, activity, design, readNotificationIds, localDrivers, localTrucks }));
  }, [trips, handledIds, resolvedIds, activity, design, readNotificationIds, localDrivers, localTrucks, storageReady]);

  const issues = useMemo(() => trips.flatMap((trip) => {
    const found: { trip: Trip; title: string; detail: string; type: "red" | "amber" | "blue" }[] = [];
    if (trip.status === "Задержка") found.push({ trip, title: `Перевозка ${trip.id} задерживается`, detail: `${trip.from} → ${trip.to} · ETA ${trip.eta}`, type: "red" });
    if (trip.status === "Не назначен") found.push({ trip, title: `Не назначены машина и водитель для ${trip.id}`, detail: `${trip.from} → ${trip.to} · загрузка ${trip.pickup}`, type: "amber" });
    if (trip.documentMissing) found.push({ trip, title: `Проверьте документы ${trip.id}`, detail: `${trip.customer} · не отмечен комплект CMR`, type: "amber" });
    if (!["Доставлен", "Отменён"].includes(trip.status) && trip.lastUpdateMinutes >= 90) found.push({ trip, title: `Давно нет обновления по ${trip.id}`, detail: `${trip.from} → ${trip.to} · ${trip.lastUpdateMinutes} мин назад`, type: "blue" });
    return found;
  }), [trips]);

  useEffect(() => {
    if (!showNotifications) return;
    function dismissNotifications(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent && event.key === "Escape") {
        setShowNotifications(false);
      } else if (event instanceof MouseEvent && notificationRootRef.current && !notificationRootRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    }
    document.addEventListener("mousedown", dismissNotifications);
    document.addEventListener("keydown", dismissNotifications);
    return () => {
      document.removeEventListener("mousedown", dismissNotifications);
      document.removeEventListener("keydown", dismissNotifications);
    };
  }, [showNotifications]);

  const openIssues = issues.filter((issue) => !handledIds.includes(`${issue.trip.id}:${issue.title}`) && !resolvedIds.includes(`${issue.trip.id}:${issue.title}`));
  const notificationItems = issues.filter((issue) => !resolvedIds.includes(`${issue.trip.id}:${issue.title}`));
  const unreadNotificationCount = cloudMode ? cloudNotifications.filter((item)=>!item.read_at).length : notificationItems.filter((issue) => !readNotificationIds.includes(`${issue.trip.id}:${issue.title}`)).length;
  const workingIssues = issues.filter((issue) => handledIds.includes(`${issue.trip.id}:${issue.title}`) && !resolvedIds.includes(`${issue.trip.id}:${issue.title}`));
  const activeTrip = trips.find((trip) => trip.id === activeTripId) ?? null;
  const activeTripIssues = activeTrip ? issues.filter((issue) => issue.trip.id === activeTrip.id && !resolvedIds.includes(`${issue.trip.id}:${issue.title}`)) : [];
  const tripActivity = activeTrip ? [...(cloudTripEvents[activeTrip.id]??[]),...activity.filter((entry) => entry.tripId === activeTrip.id)] : [];
  useEffect(()=>{
    if(!cloudMode||!activeTrip?.dbTripId) return;
    let active=true;
    void createClient().from("trip_events").select("id,message,created_at").eq("trip_id",activeTrip.dbTripId).order("created_at",{ascending:false}).limit(30).then(({data,error})=>{
      if(active&&!error&&data) setCloudTripEvents((current)=>({...current,[activeTrip.id]:data.map((entry)=>({id:entry.id,text:entry.message,at:new Date(entry.created_at).toLocaleString("ru-RU"),tripId:activeTrip.id}))}));
    });
    return ()=>{active=false;};
  },[cloudMode,activeTrip?.dbTripId,activeTrip?.id]);
  const assignmentDriverOptions = cloudMode ? cloudDrivers.filter((driver) => driver.status === "available" || driver.id===activeTrip?.driverId).map((driver) => driver.name) : [...new Set([...sampleDrivers.filter((driver) => driver !== "Свободный водитель"), ...demoAssignableDrivers,...localDrivers.map((driver)=>driver.name)])]
    .filter((driver) => !trips.some((trip) => trip.id !== activeTripId && !["Доставлен", "Отменён"].includes(trip.status) && trip.driver === driver));
  const assignmentTruckRoster = cloudMode ? cloudTrucks.filter((truck) => truck.status === "available" || truck.id===activeTrip?.truckId).map((truck) => ({ name:truckLabel(truck), type:truck.type, capacityTons:Number(truck.capacity_tons)||0 })) : [...sampleTrucks.map((name) => ({ name, type: trips.find((trip) => trip.truck === name)?.truckType ?? "Тент", capacityTons: 24 })), ...demoAssignableTrucks, ...localTrucks.map(({name,type,capacityTons})=>({name,type,capacityTons}))];
  const assignmentTruckOptions = assignmentTruckRoster
    .filter((truck, index, roster) => roster.findIndex((item) => item.name === truck.name) === index)
    .filter((truck) => truck.type === activeTrip?.truckType && (!activeTrip?.cargoWeightTons || truck.capacityTons >= activeTrip.cargoWeightTons) && !trips.some((trip) => trip.id !== activeTripId && !["Доставлен", "Отменён"].includes(trip.status) && trip.truck === truck.name));
  const demoDriverRoster = cloudMode ? cloudDrivers.map((driver)=>driver.name) : [...new Set([...trips.map((trip) => trip.driver).filter((driver) => driver !== "Не назначен"), ...demoAssignableDrivers,...localDrivers.map((driver)=>driver.name)])];
  const demoTruckRoster = cloudMode ? cloudTrucks.map(truckLabel) : [...new Set([...trips.map((trip) => trip.truck).filter((truck) => truck !== "Не назначена"), ...demoAssignableTrucks.map((truck) => truck.name),...localTrucks.map((truck)=>truck.name)])];
  const activeTripsCount=trips.filter((trip)=>!['Не назначен','Доставлен','Отменён'].includes(trip.status)).length;
  const availableTruckCount=cloudMode?cloudTrucks.filter((truck)=>truck.status==="available").length:demoTruckRoster.filter((truck)=>!trips.some((trip)=>trip.truck===truck&&!['Доставлен','Отменён'].includes(trip.status))).length;

  function recordTripEvent(tripId: string, text: string) {
    const timestamp = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    setActivity((current) => [{ id: `${Date.now()}`, text, at: timestamp, tripId }, ...current].slice(0, 40));
  }

  async function updateTripStatus(trip: Trip, status: TripStatus) {
    if (status === trip.status) return;
    if (cloudMode) {
      if (!trip.dbTripId) { setNotice("Сначала назначь водителя и машину — так для заказа создастся рейс."); return; }
      const dbStatus: Record<TripStatus,string> = { "Не назначен":"new", "Назначен":"assigned", "Загрузка":"loading", "В пути":"in_transit", "На границе":"border", "Таможня":"customs", "Разгрузка":"unloading", "Задержка":"delayed", "Доставлен":"delivered", "Отменён":"cancelled" };
      try {
        const { error } = await createClient().from("trips").update({ status:dbStatus[status], updated_at:new Date().toISOString() }).eq("id",trip.dbTripId);
        if (error) throw error;
      } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Не удалось сохранить статус в общей базе."); return; }
      if(status==="Доставлен"||status==="Отменён"){
        if(trip.driverId) setCloudDrivers((rows)=>rows.map((row)=>row.id===trip.driverId?{...row,status:"available"}:row));
        if(trip.truckId) setCloudTrucks((rows)=>rows.map((row)=>row.id===trip.truckId?{...row,status:"available"}:row));
      }
      void refreshCloudNotifications();
    }
    setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, status, lastUpdateMinutes: 0, ...(status === "Не назначен" ? { driver: "Не назначен", truck: "Не назначена" } : {}) } : item));
    recordTripEvent(trip.id, `Статус изменён: «${trip.status}» → «${status}» диспетчером`);
  }

  async function assignTrip(event: FormEvent<HTMLFormElement>, trip: Trip) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const driver = String(data.get("driver") || "");
    const truck = String(data.get("truck") || "");
    const selectedTruck = assignmentTruckRoster.find((item) => item.name === truck);
    const truckType = selectedTruck?.type;
    if (!driver || !truck || truckType !== trip.truckType || (trip.cargoWeightTons && (selectedTruck?.capacityTons ?? 0) < trip.cargoWeightTons)) {
      setNotice("Выбери машину с подходящим кузовом и достаточной демо-грузоподъёмностью.");
      return;
    }
    const driverBusy = trips.some((item) => item.id !== trip.id && !["Доставлен", "Отменён"].includes(item.status) && item.driver === driver);
    const truckBusy = trips.some((item) => item.id !== trip.id && !["Доставлен", "Отменён"].includes(item.status) && item.truck === truck);
    if (driverBusy || truckBusy) {
      setNotice("Этот водитель или машина уже назначены на незавершённый демо-рейс. Обнови карточку и выбери свободный ресурс.");
      return;
    }
    const nextStatus = trip.status === "Не назначен" ? "Назначен" : trip.status;
    let dbTripId = trip.dbTripId;
    let driverId = trip.driverId;
    let truckId = trip.truckId;
    if (cloudMode) {
      const dbDriver = cloudDrivers.find((item) => item.name === driver);
      const dbTruck = cloudTrucks.find((item) => truckLabel(item) === truck);
      if (!trip.dbOrderId || !dbDriver || !dbTruck) { setNotice("Выбери водителя и машину из списка этой компании."); return; }
      const payload = { company_id:companyId, order_id:trip.dbOrderId, driver_id:dbDriver.id, truck_id:dbTruck.id, status:"assigned", created_by:(await createClient().auth.getUser()).data.user?.id };
      try {
        const supabase = createClient();
        const result = trip.dbTripId
          ? await supabase.from("trips").update({ driver_id:dbDriver.id,truck_id:dbTruck.id,status:trip.status === "Не назначен" ? "assigned" : undefined,updated_at:new Date().toISOString() }).eq("id",trip.dbTripId).select("id").single()
          : await supabase.from("trips").insert(payload).select("id").single();
        if (result.error) throw result.error;
        dbTripId = result.data.id; driverId = dbDriver.id; truckId = dbTruck.id;
        setCloudDrivers((rows) => rows.map((row) => row.id === dbDriver.id ? {...row,status:"on_trip"} : row));
        setCloudTrucks((rows) => rows.map((row) => row.id === dbTruck.id ? {...row,status:"on_trip"} : row));
      } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Не удалось назначить ресурсы. Возможно, один из них уже занят."); return; }
      void refreshCloudNotifications();
    }
    setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, driver, truck, status: nextStatus, dbTripId, driverId, truckId } : item));
    recordTripEvent(trip.id, `Назначены водитель ${driver} и машина ${truck}`);
    setAssignmentTripId(null);
    setNotice(`Водитель и машина назначены на ${trip.id}. Проверь совместимость и график в реальности.`);
  }

  function recordDriverCheckin(trip: Trip) {
    setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, lastUpdateMinutes: 0, demoCheckpoint: `Подтверждение водителя · ${trip.from} (демо)` } : item));
    recordTripEvent(trip.id, "Добавлено демонстрационное подтверждение водителя; координаты GPS не получены");
    setNotice("Демо-отметка добавлена. Это не GPS и не подтверждение от реального водителя.");
  }

  function updateEstimate(trip: Trip, field: keyof NonNullable<Trip["estimate"]>, value: string) {
    const parsedValue = value === "" ? 0 : Math.max(0, Number(value) || 0);
    setTrips((current) => current.map((item) => item.id === trip.id ? {
      ...item, estimate: { distanceKm: 0, fuelLitersPer100Km: 0, fuelPricePerLiter: 0, tolls: 0, driverPay: 0, ...item.estimate, [field]: parsedValue },
    } : item));
  }

  async function saveTripEstimate(tripId: string, estimate: NonNullable<Trip["estimate"]>, route?: { distanceKm: number; durationMinutes: number; updatedAt: string }) {
    const trip=trips.find((item)=>item.id===tripId);
    if(cloudMode){
      if(!trip?.dbOrderId){setNotice("Сначала сохрани заказ в базе компании.");return;}
      const result=await createClient().from("cost_estimates").upsert({company_id:companyId,order_id:trip.dbOrderId,distance_km:route?.distanceKm??estimate.distanceKm,fuel_liters_per_100_km:estimate.fuelLitersPer100Km,fuel_price_per_liter:estimate.fuelPricePerLiter,fuel_type:estimate.fuelType??"ДТ",fuel_price_checked_at:estimate.fuelPriceCheckedAt||null,tolls:estimate.tolls,driver_pay:estimate.driverPay,commission_percent:estimate.commissionPercent??0,currency:estimate.currency??"KZT",route_duration_minutes:route?.durationMinutes??trip.routeDurationMinutes??null,route_updated_at:route?.updatedAt??trip.routeUpdatedAt??null,updated_at:new Date().toISOString()},{onConflict:"order_id"});
      if(result.error){setNotice(result.error.message);return;}
    }
    setTrips((current) => current.map((trip) => trip.id === tripId ? {
      ...trip,
      estimate,
      ...(route ? { roadDistanceKm: route.distanceKm, routeDurationMinutes: route.durationMinutes, routeUpdatedAt: route.updatedAt } : {}),
    } : trip));
    recordTripEvent(tripId, route ? `Автоматически получен маршрут OSRM: ${route.distanceKm} км` : "Диспетчер сохранил предварительный расчёт стоимости");
  }

  function toggleDocument(trip: Trip) {
    const nowMarked = trip.documentMissing;
    setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, documentMissing: !item.documentMissing } : item));
    recordTripEvent(trip.id, nowMarked ? "Диспетчер отметил наличие CMR (действительность не проверялась)" : "Диспетчер снял отметку CMR и запросил повторную проверку");
  }

  async function uploadTripDocument(trip: Trip, file?: File) {
    if (!file) return;
    const allowed = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) { setNotice("Поддерживаются PDF, JPG, PNG и WEBP."); return; }
    if (file.size > 15 * 1024 * 1024) { setNotice("Файл больше 15 МБ. Выбери файл меньшего размера."); return; }
    const id = `${trip.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      if (cloudMode) {
        if (!trip.dbOrderId) throw new Error("Сначала сохрани заказ в общей базе.");
        const supabase = createClient();
        const safeName = file.name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g,"-").slice(-100) || "document";
        const storagePath = `${companyId}/${trip.dbOrderId}/${crypto.randomUUID()}-${safeName}`;
        const upload = await supabase.storage.from("trip-documents").upload(storagePath,file,{contentType:file.type,upsert:false});
        if (upload.error) throw upload.error;
        const saved = await supabase.from("documents").insert({ company_id:companyId,order_id:trip.dbOrderId,trip_id:trip.dbTripId??null,type:"other",file_path:storagePath,file_name:file.name,content_type:file.type }).select("id,created_at").single();
        if (saved.error) { await supabase.storage.from("trip-documents").remove([storagePath]); throw saved.error; }
        const metadata: TripDocument = { id:saved.data.id,name:file.name,type:file.type,size:file.size,storagePath,uploadedAt:new Date(saved.data.created_at).toLocaleString("ru-RU") };
        setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, documents:[...(item.documents??[]),metadata],documentMissing:false } : item));
        recordTripEvent(trip.id,`Добавлен документ ${file.name} в защищённое хранилище компании`);
        setNotice(`Файл «${file.name}» загружен в защищённое хранилище компании.`); return;
      }
      await saveLocalDocument(id, file);
      const metadata: TripDocument = { id, name: file.name, type: file.type, size: file.size, uploadedAt: new Date().toLocaleString("ru-RU") };
      setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, documents: [...(item.documents ?? []), metadata], documentMissing: false } : item));
      recordTripEvent(trip.id, `Добавлен файл ${file.name} в локальное хранилище этого браузера`);
      setNotice(`Файл «${file.name}» сохранён на этом устройстве. Для команды он пока не доступен.`);
    } catch { setNotice("Не удалось сохранить файл в локальном хранилище браузера."); }
  }

  async function downloadTripFile(file: TripDocument) {
    if (!cloudMode || !file.storagePath) { await downloadLocalDocument(file.id,file.name); return; }
    try {
      const { data,error } = await createClient().storage.from("trip-documents").createSignedUrl(file.storagePath,60);
      if (error) throw error;
      const link = document.createElement("a"); link.href=data.signedUrl; link.download=file.name; link.rel="noreferrer"; link.click();
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Не удалось создать временную ссылку для файла."); }
  }

  function resolveIssue(issue: (typeof issues)[number]) {
    const issueId = `${issue.trip.id}:${issue.title}`;
    setResolvedIds((current) => [...new Set([...current, issueId])]);
    const timestamp = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    setActivity((current) => [{ id: `${Date.now()}`, text: `После проверки закрыт сигнал «${issue.title}»`, at: timestamp }, ...current].slice(0, 8));
  }

  function handleIssuesForTrips(tripIds: string[]) {
    const matches = issues.filter((issue) => tripIds.includes(issue.trip.id) && !handledIds.includes(`${issue.trip.id}:${issue.title}`) && !resolvedIds.includes(`${issue.trip.id}:${issue.title}`));
    if (!matches.length) return;
    const newHandled = matches.map((issue) => `${issue.trip.id}:${issue.title}`);
    setHandledIds((current) => [...new Set([...current, ...newHandled])]);
    const timestamp = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    const log = { id: `${Date.now()}`, text: `Взято в работу: ${matches.length} предупреждений по ${new Set(matches.map((issue) => issue.trip.id)).size} перевозкам`, at: timestamp };
    setActivity((current) => [log, ...current].slice(0, 8));
    setNotice("Предупреждения отмечены «В работе». Причина не считается устранённой.");
    setSelectedIds([]);
  }

  function handleSelectedIssues() { handleIssuesForTrips(selectedIds); }

  async function markCloudNotificationRead(item: CloudNotification) {
    const openedAt=new Date().toISOString();
    try {
      const {error}=await createClient().from("notifications").update({read_at:openedAt}).eq("id",item.id);
      if(error) throw error;
      setCloudNotifications((rows)=>rows.map((row)=>row.id===item.id?{...row,read_at:openedAt}:row));
      const related=trips.find((trip)=>trip.dbTripId===item.trip_id);
      setShowNotifications(false);
      if(related) setActiveTripId(related.id); else setNotice(item.message);
    } catch(cause) { setNotice(cause instanceof Error?cause.message:"Не удалось обновить уведомление."); }
  }

  async function refreshCloudNotifications() {
    if(!cloudMode||!companyId) return;
    const {data,error}=await createClient().from("notifications").select("id,title,message,type,trip_id,read_at,created_at").eq("company_id",companyId).order("created_at",{ascending:false}).limit(50);
    if(!error&&data) setCloudNotifications(data as CloudNotification[]);
  }

  async function markAllCloudNotificationsRead() {
    const unread=cloudNotifications.filter((item)=>!item.read_at);
    if(!unread.length) return;
    const readAt=new Date().toISOString();
    try {
      const {data:{user}}=await createClient().auth.getUser();
      if(!user) throw new Error("Сессия истекла. Войди снова.");
      const {error}=await createClient().from("notifications").update({read_at:readAt}).eq("user_id",user.id).is("read_at",null);
      if(error) throw error;
      setCloudNotifications((rows)=>rows.map((row)=>row.read_at?row:{...row,read_at:readAt}));
    } catch(cause) { setNotice(cause instanceof Error?cause.message:"Не удалось отметить уведомления прочитанными."); }
  }

  async function signOut() {
    try {
      if(cloudMode){const {error}=await createClient().auth.signOut();if(error) throw error;window.location.assign("/login");return;}
      setShowProfileMenu(false);
    } catch(cause) { setNotice(cause instanceof Error?cause.message:"Не удалось завершить сеанс."); }
  }

  const filteredTrips = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("ru");
    if (!needle) return trips;
    return trips.filter((trip) => [trip.id, trip.cargo, trip.from, trip.to, ...(trip.intermediateStops ?? []), trip.driver, trip.truck, trip.status].join(" ").toLocaleLowerCase("ru").includes(needle));
  }, [query, trips]);
  const sectionTrips = activeNav === "Перевозки" ? filteredTrips.filter((trip) => trip.status !== "Не назначен" && !["Доставлен", "Отменён"].includes(trip.status)) : filteredTrips;

  async function createTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const newTrip: Trip = {
      id: `#${Math.max(...trips.map((trip) => Number(trip.id.replace("#", ""))), 1023) + 1}`,
      cargo: String(data.get("cargo")), from: String(data.get("from")), to: String(data.get("to")),
      driver: "Не назначен", truck: "Не назначена", status: "Не назначен", eta: "Не задано", priority: "Обычный",
      customer: String(data.get("customer") || "Клиент не указан"), pickup: String(data.get("pickup") || "Не задано"),
      truckType: String(data.get("truckType") || "Тент"), documentMissing: false, lastUpdateMinutes: 0, demoCheckpoint: "Нет координаты — машина не назначена",
      cargoWeightTons: Number(data.get("weight")) || 0, cargoVolumeM3: Number(data.get("volume")) || 0,
      deliveryDate: String(data.get("deliveryDate") || ""), price: Number(data.get("price")) || 0, notes: String(data.get("notes") || ""), documents: [],
      intermediateStops: String(data.get("stops") || "").split(/[\n,;]/).map((stop) => stop.trim()).filter(Boolean),
    };
    if (cloudMode) {
      try {
        const result = await createClient().from("orders").insert({ company_id:companyId,customer_name:newTrip.customer,cargo:newTrip.cargo,weight_kg:(newTrip.cargoWeightTons||0)*1000,volume_m3:newTrip.cargoVolumeM3,pickup_location:newTrip.from,delivery_location:newTrip.to,intermediate_stops:newTrip.intermediateStops,pickup_date:data.get("pickup")||null,delivery_date:data.get("deliveryDate")||null,truck_type:newTrip.truckType,price_amount:newTrip.price||null,status:"new",priority:newTrip.priority === "Высокий" ? "high" : "normal",notes:newTrip.notes||"" }).select("id").single();
        if (result.error) throw result.error;
        newTrip.id = `#${result.data.id.slice(0,8).toUpperCase()}`; newTrip.dbOrderId = result.data.id;
      } catch (cause: unknown) {
        const err = cause as { message?: string } | undefined;
        const msg = err?.message || (cause instanceof Error ? cause.message : "Не удалось сохранить заказ в общей базе.");
        setNotice(`Ошибка: ${msg}`);
        return;
      }
    }
    setTrips((current) => [newTrip, ...current]);
    setShowCreate(false);
    setNotice(cloudMode ? `Заказ ${newTrip.id} сохранён в базе компании.` : `Заказ ${newTrip.id} добавлен в демонстрационный список.`);
    window.setTimeout(() => setNotice(""), 3500);
  }

  async function updateTrip(event: FormEvent<HTMLFormElement>, trip: Trip) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const cargo = String(data.get("cargo") || trip.cargo).trim();
    const from = String(data.get("from") || trip.from).trim();
    const to = String(data.get("to") || trip.to).trim();
    const customer = String(data.get("customer") || trip.customer).trim();
    const truckType = String(data.get("truckType") || trip.truckType);
    const cargoWeightTons = Number(data.get("weight")) || 0;
    const cargoVolumeM3 = Number(data.get("volume")) || 0;
    const price = Number(data.get("price")) || 0;
    const pickupInput = String(data.get("pickup") || "");
    const deliveryDate = String(data.get("deliveryDate") || "");
    const notes = String(data.get("notes") || "");
    const intermediateStops = String(data.get("stops") || "").split(/[\n,;]/).map((stop) => stop.trim()).filter(Boolean);

    if (cloudMode && trip.dbOrderId) {
      try {
        const { error } = await createClient().from("orders").update({
          cargo,
          pickup_location: from,
          delivery_location: to,
          customer_name: customer,
          truck_type: truckType,
          weight_kg: cargoWeightTons * 1000,
          volume_m3: cargoVolumeM3,
          price_amount: price || null,
          pickup_date: pickupInput || null,
          delivery_date: deliveryDate || null,
          notes,
          intermediate_stops: intermediateStops,
          updated_at: new Date().toISOString(),
        }).eq("id", trip.dbOrderId);
        if (error) throw error;
      } catch (cause) {
        setNotice(cause instanceof Error ? cause.message : "Не удалось сохранить изменения заказа.");
        return;
      }
    }

    setTrips((current) => current.map((item) => item.id === trip.id ? {
      ...item,
      cargo,
      from,
      to,
      customer,
      truckType,
      cargoWeightTons,
      cargoVolumeM3,
      price,
      pickup: pickupInput ? new Date(pickupInput).toLocaleDateString("ru-RU") : item.pickup,
      deliveryDate,
      notes,
      intermediateStops,
    } : item));
    setEditingTrip(null);
    setNotice(`Заказ ${trip.id} успешно обновлён.`);
    recordTripEvent(trip.id, `Параметры заказа обновлены диспетчером`);
  }

  async function deleteTrip(trip: Trip) {
    if (!window.confirm(`Удалить заказ ${trip.id} (${trip.cargo})? Это действие нельзя отменить.`)) return;
    if (cloudMode && trip.dbOrderId) {
      try {
        const supabase = createClient();
        if (trip.dbTripId) {
          const { error: tripError } = await supabase.from("trips").delete().eq("order_id", trip.dbOrderId);
          if (tripError) throw tripError;
        }
        const { error: orderError } = await supabase.from("orders").delete().eq("id", trip.dbOrderId);
        if (orderError) throw orderError;
      } catch (cause) {
        setNotice(cause instanceof Error ? cause.message : "Не удалось удалить заказ из базы.");
        return;
      }
    }
    setTrips((current) => current.filter((item) => item.id !== trip.id));
    setActiveTripId(null);
    setNotice(`Заказ ${trip.id} удалён из системы.`);
  }

  async function addDriver(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data=new FormData(event.currentTarget);
    const driver={id:crypto.randomUUID(),name:String(data.get("name")||"").trim(),phone:String(data.get("phone")||"").trim(),license:String(data.get("license")||"").trim()};
    try {
      if (cloudMode) {
        const result=await createClient().from("drivers").insert({company_id:companyId,name:driver.name,phone:driver.phone||null,license_number:driver.license||null,status:"available"}).select("*").single();
        if(result.error) throw result.error;
        setCloudDrivers((rows)=>[...rows,result.data as typeof cloudDrivers[number]]);
      } else setLocalDrivers((rows)=>[driver,...rows]);
      setShowAddDriver(false); setNotice(`Водитель ${driver.name} добавлен в ${cloudMode?"компанию":"демо-список"}.`);
    } catch(cause) { setNotice(cause instanceof Error?cause.message:"Не удалось добавить водителя."); }
  }

  async function addTruck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const brand = String(data.get("brand") || "").trim();
    const model = String(data.get("model") || "").trim();
    const number = String(data.get("number") || "").trim();
    const type = String(data.get("type") || "Тент");
    const capacityTons = Number(data.get("capacity")) || 0;
    const truck: LocalTruck = {
      id: crypto.randomUUID(),
      name: `${brand} ${model} · ${number}`,
      type,
      capacityTons,
      mileage: Number(data.get("mileage")) || 0,
      maintenanceDue: String(data.get("maintenance") || ""),
    };
    try {
      if (cloudMode) {
        if (!companyId) {
          setNotice("Сначала загрузите данные компании.");
          return;
        }
        const result = await createClient()
          .from("trucks")
          .insert({
            company_id: companyId,
            brand,
            model,
            number,
            type,
            capacity_tons: capacityTons || null,
            mileage_km: truck.mileage || null,
            maintenance_due: truck.maintenanceDue || null,
            status: "available",
          })
          .select("*")
          .single();
        if (result.error) throw result.error;
        setCloudTrucks((rows) => [result.data as CloudTruck, ...rows]);
      } else {
        setLocalTrucks((rows) => [truck, ...rows]);
      }
      setShowAddTruck(false);
      setNotice(`Машина ${truck.name} добавлена в ${cloudMode ? "автопарк компании" : "демо-список"}.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Не удалось добавить машину.");
    }
  }

  const pageDescriptions: Record<string, string> = {
    "Обзор": "Сводка по заказам, сигналам и перевозкам на одной панели.",
    "Заказы": "Создавай заявки клиентов и проверяй их готовность к назначению.",
    "Перевозки": "Следи за исполнением назначенных и ожидающих назначения рейсов.",
    "Водители": "Водители из текущего демо-пула и связанные с ними рейсы.",
    "Автопарк": "Список машин и их демонстрационная занятость по заказам.",
    "Карта": "Схема направлений. Для точного пути используй расчёт маршрута в отдельном разделе.",
    "Документы": "Контроль отметок по комплектам документов; подлинность не проверяется.",
    "Расчёт цены": "Оценивай заказ по дорожному расстоянию, расходу и введённым тарифам.",
    "Аналитика": "Операционные показатели по текущему набору заказов.",
    "Настройки": "Персонализируй внешний вид Dispatrix и параметры рабочего пространства.",
  };
  const isOverview = activeNav === "Обзор";
  const isTripList = activeNav === "Заказы" || activeNav === "Перевозки";

  return (
    <main className={`app-shell theme-${design}`}>
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="Dispatrix, на главную"><BrandMark /><span className="brand-word">dispa<span>trix</span></span></a>
        <div className="workspace-picker"><div className="workspace-avatar">{workspaceName.slice(0,1).toUpperCase()}</div><div className="workspace-copy"><strong>{workspaceName}</strong><span>{cloudMode?"Общая база компании":"Демо-рабочее пространство"}</span></div><span className="chevron">⌄</span></div>
        <div className="nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="main-nav" aria-label="Главная навигация">
          {navigation.map(([label, glyph]) => <button key={label} title={pageDescriptions[label]} aria-label={`${label}: ${pageDescriptions[label]}`} className={`nav-item${activeNav === label ? " selected" : ""}`} onClick={() => { setActiveNav(label); setQuery(""); }}><Icon>{glyph}</Icon><span>{label}</span>{label === "Заказы" && <span className="nav-count">{trips.filter((trip) => !["Доставлен", "Отменён"].includes(trip.status)).length}</span>}</button>)}
        </nav>
        <div className="sidebar-spacer" />
        <div className="plan-card"><div className="plan-icon">✦</div><strong>Начните с малого</strong><p>Dispatrix растёт вместе с вашей командой. Все данные сейчас демонстрационные.</p><button onClick={() => setNotice("Скоро здесь появятся настройки команды.")}>О продукте <span>→</span></button></div>
        <button className={`nav-item settings-item${activeNav === "Настройки" ? " selected" : ""}`} title={pageDescriptions["Настройки"]} onClick={() => setActiveNav("Настройки")}><Icon>⚙</Icon><span>Настройки</span></button>
        <div className="profile"><div className="profile-avatar">{accountLabel.split(/[ @._-]/).filter(Boolean).map((part)=>part[0]).slice(0,2).join("").toUpperCase()}</div><div className="profile-copy"><strong>{accountLabel}</strong><span>{cloudMode?accountRole:accountRole}</span></div><button className="more-button" aria-label="Меню профиля" aria-expanded={showProfileMenu} onClick={()=>setShowProfileMenu((open)=>!open)}>•••</button>{showProfileMenu&&<div className="profile-menu"><button onClick={()=>{setActiveNav("Настройки");setShowProfileMenu(false);}}>Настройки</button>{cloudMode&&<button onClick={()=>void signOut()}>Выйти из аккаунта</button>}</div>}</div>
      </aside>

      <section className="main-area" id="overview">
        <header className="topbar">
          <div className="breadcrumbs"><span>Рабочее пространство</span><b>/</b><strong>{activeNav}</strong></div>
          <div className="top-actions">
            <label className="global-search"><span>⌕</span><input aria-label="Поиск по заказам и водителям" placeholder="Поиск по заказам и водителям" value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label>
            <div className="notification-wrap" ref={notificationRootRef}>
              <button className={`icon-button notification-button${unreadNotificationCount ? " has-unread" : ""}`} aria-label={`Центр уведомлений${unreadNotificationCount ? `, непрочитано: ${unreadNotificationCount}` : ""}`} aria-expanded={showNotifications} aria-controls="notification-center" onClick={() => setShowNotifications((open) => !open)}>♧{unreadNotificationCount > 0 && <span className="notification-count">{unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}</span>}</button>
              {showNotifications && <section className="notification-center" id="notification-center" aria-label="Центр уведомлений">
                <header className="notification-center-head"><div><strong>Сигналы по заказам</strong><small>{unreadNotificationCount ? `${unreadNotificationCount} непрочитано` : "Всё просмотрено"} · {cloudMode?"события компании":"демо-данные"}</small></div><button className="notification-close" aria-label="Закрыть уведомления" onClick={() => setShowNotifications(false)}>×</button></header>
                {cloudMode ? (cloudNotifications.length ? <div className="notification-list">{cloudNotifications.map((item)=>{const related=trips.find((trip)=>trip.dbTripId===item.trip_id);const isRead=Boolean(item.read_at);const kind=item.type.includes("delay")?"red":item.type.includes("status")?"blue":"amber";return <button className={`notification-item ${isRead?"read":"unread"}`} key={item.id} onClick={()=>void markCloudNotificationRead(item)}><span className={`notification-mark ${kind}`}>{kind==="red"?"!":kind==="blue"?"↻":"⌁"}</span><span className="notification-copy"><strong>{item.title}</strong><small>{item.message}</small><em>{related?`Открыть заказ ${related.id} →`:new Date(item.created_at).toLocaleString("ru-RU")}</em></span>{!isRead&&<i className="notification-unread-dot" aria-label="Новое"/>}</button>;})}</div> : <div className="notification-empty"><strong>Нет уведомлений</strong><span>Назначение и изменение статуса рейса создают уведомления для участников компании.</span></div>) : notificationItems.length ? <div className="notification-list">{notificationItems.map((issue) => {
                  const issueId = `${issue.trip.id}:${issue.title}`;
                  const isRead = readNotificationIds.includes(issueId);
                  return <button className={`notification-item ${isRead ? "read" : "unread"}`} key={issueId} onClick={() => { setReadNotificationIds((current) => current.includes(issueId) ? current : [...current, issueId]); setShowNotifications(false); setActiveTripId(issue.trip.id); }}>
                    <span className={`notification-mark ${issue.type}`}>{issue.type === "red" ? "!" : issue.type === "amber" ? "⌁" : "↻"}</span><span className="notification-copy"><strong>{issue.title}</strong><small>{issue.detail}</small><em>Открыть заказ {issue.trip.id} →</em></span>{!isRead && <i className="notification-unread-dot" aria-label="Новое" />}
                  </button>;
                })}</div> : <div className="notification-empty"><strong>Нет активных сигналов</strong><span>Новые появятся при задержке, незакрытом назначении, давно не обновлявшемся рейсе или непроверенном документе.</span></div>}
                <footer className="notification-center-foot"><span>{cloudMode?"Уведомления создаются триггерами базы и видны участникам компании.":"Сигналы построены по демо-статусам. Это не push-уведомления и не GPS."}</span>{unreadNotificationCount > 0 && <button onClick={()=>cloudMode?void markAllCloudNotificationsRead():setReadNotificationIds((current) => [...new Set([...current, ...notificationItems.map((issue) => `${issue.trip.id}:${issue.title}`)])])}>Прочитать все</button>}</footer>
              </section>}
            </div>
            <div className="top-avatar">{accountLabel.split(/[ @._-]/).filter(Boolean).map((part)=>part[0]).slice(0,2).join("").toUpperCase()}</div>
          </div>
        </header>

        <div className="content">
          <section className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-dot" /> {isOverview ? "СВОДКА НА СЕГОДНЯ" : "DISPATRIX · РАБОЧИЙ РАЗДЕЛ"}</div><h1>{activeNav === "Обзор" ? "Операционный центр" : activeNav}</h1><p className="section-description"><span aria-hidden="true">ⓘ</span>{pageDescriptions[activeNav]}</p></div>
            {(activeNav === "Обзор" || activeNav === "Заказы") && <button className="primary-button" onClick={() => setShowCreate(true)}><span>＋</span> Создать заказ</button>}
            {activeNav === "Водители" && <button className="primary-button" onClick={() => setShowAddDriver(true)}><span>＋</span> Добавить водителя</button>}
            {activeNav === "Автопарк" && <button className="primary-button" onClick={() => setShowAddTruck(true)}><span>＋</span> Добавить машину</button>}
          </section>
          {cloudLoadError && <div className="auth-error" role="alert">Не удалось загрузить рабочее пространство: {cloudLoadError}</div>}

          <section className="metric-grid" aria-label="Ключевые показатели" hidden={!isOverview}>
            <article className="metric-card"><div className="metric-top"><span>Открытые перевозки</span><span className="metric-icon blue">⇄</span></div><div className="metric-value">{trips.filter((trip) => !["Доставлен", "Отменён"].includes(trip.status)).length} <span className="metric-caption">из демо-списка</span></div><div className="metric-foot">число обновляется вместе со списком</div><div className="sparkline blue-line"><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
            <article className="metric-card"><div className="metric-top"><span>Свободные машины</span><span className="metric-icon green">▰</span></div><div className="metric-value">{demoTruckRoster.filter((truck) => !trips.some((trip) => trip.truck === truck && !["Доставлен", "Отменён"].includes(trip.status))).length} <span className="metric-caption">из {demoTruckRoster.length} в демо</span></div><div className="metric-foot">по указанному демонстрационному парку</div><div className="mini-progress"><span style={{ width: `${Math.round(demoTruckRoster.filter((truck) => !trips.some((trip) => trip.truck === truck && !["Доставлен", "Отменён"].includes(trip.status))).length / sampleTrucks.length * 100)}%` }} /></div></article>
            <article className="metric-card"><div className="metric-top"><span>Требуют внимания</span><span className="metric-icon amber">⌁</span></div><div className="metric-value">{openIssues.length + workingIssues.length} <span className="metric-change warning">не закрыто</span></div><div className="metric-foot">новых: {openIssues.length} · в работе: {workingIssues.length}</div><div className="sparkline amber-line"><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
            <article className="metric-card"><div className="metric-top"><span>Доставлено</span><span className="metric-icon violet">✓</span></div><div className="metric-value">{trips.filter((trip) => trip.status === "Доставлен").length} <span className="metric-caption">в демо-списке</span></div><div className="metric-foot">это не отчёт за календарный день</div><div className="mini-progress violet-progress"><span style={{ width: `${trips.length ? Math.round(trips.filter((trip) => trip.status === "Доставлен").length / trips.length * 100) : 0}%` }} /></div></article>
          </section>

          <section className="attention-card" hidden={!isOverview}>
            <div className="attention-heading"><div className="attention-symbol">!</div><div><h2>Очередь внимания <span>{openIssues.length}</span></h2><p>Автоправила находят сигналы; решение остаётся за диспетчером.</p></div><button className="bulk-action" disabled={!selectedIds.length} onClick={handleSelectedIssues}>Взять в работу ({selectedIds.length})</button></div>
            <div className="attention-list">
              {openIssues.slice(0, 8).map((issue) => <div className="attention-item" key={`${issue.trip.id}:${issue.title}`}><input aria-label={`Выбрать ${issue.title}`} type="checkbox" checked={selectedIds.includes(issue.trip.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...new Set([...current, issue.trip.id])] : current.filter((id) => id !== issue.trip.id))} /><button className="attention-open" onClick={() => setActiveTripId(issue.trip.id)}><span className={`attention-item-icon ${issue.type}`}>{issue.type === "red" ? "↗" : issue.type === "amber" ? "▧" : "◷"}</span><span className="attention-copy"><strong>{issue.title}</strong><small>{issue.detail}</small></span><span className="attention-time">Демо-сигнал</span><span className="row-arrow">›</span></button></div>)}
              {openIssues.length === 0 && <div className="queue-empty">Новых сигналов нет. Проверьте, что данные в демо актуальны.</div>}
              {workingIssues.length > 0 && <div className="working-heading">В РАБОТЕ · {workingIssues.length}</div>}
              {workingIssues.slice(0, 8).map((issue) => <div className="working-item" key={`work:${issue.trip.id}:${issue.title}`}><span className="working-state">В работе</span><span className="working-copy"><strong>{issue.title}</strong><small>{issue.detail}</small></span><button onClick={() => resolveIssue(issue)}>Закрыть после проверки</button></div>)}
            </div>
          </section>

          <section className={`dashboard-grid${isTripList ? " single-column" : ""}`} hidden={!isOverview && !isTripList}>
            <article className="panel trips-panel">
              <div className="panel-header"><div><div className="panel-title-row"><h2>{activeNav === "Заказы" ? "Все заказы" : activeNav === "Перевозки" ? "Состояние перевозок" : "Последние перевозки"}</h2><span className="subtle-count">{sectionTrips.length}</span></div><p>{activeNav === "Заказы" ? "Каждый заказ ведёт к карточке, назначению и расчёту цены" : "Статус исполнения и назначенные ресурсы"}</p></div></div>
              <div className="table-toolbar"><div className="table-search"><span>⌕</span><input aria-label="Поиск в активных перевозках" placeholder="Найти заказ..." value={query} onChange={(event) => setQuery(event.target.value)} /></div><span className="source-note">Обновление: источник демо-данных</span><button className="filter-button" onClick={() => setNotice("Сигналы рассчитываются из статуса, времени обновления и отметки о документах.")}>◷ Правила</button></div>
              <div className="table-wrap"><table><thead><tr><th>ЗАКАЗ</th><th>МАРШРУТ / КЛИЕНТ</th><th>ВОДИТЕЛЬ / МАШИНА</th><th>СТАТУС</th><th>ETA / ОБНОВЛЕНО</th><th /></tr></thead><tbody>
                {sectionTrips.slice(0, isOverview ? 8 : sectionTrips.length).map((trip) => <tr key={`${trip.id}-${trip.cargo}`}><td><button className="order-link" onClick={() => setActiveTripId(trip.id)}><span className="order-id">{trip.id}</span><small className="cargo-name">{trip.cargo}</small></button></td><td><div className="route-name">{trip.from}<span>→</span>{trip.to}</div><small className="route-distance">{trip.customer}</small></td><td><div className="driver-name">{trip.driver}</div><small className="truck-name">{trip.truck}</small></td><td><span className={`status-pill ${trip.status === "В пути" ? "in-transit" : trip.status === "Загрузка" ? "loading" : trip.status === "Задержка" ? "delayed" : "assigned"}`}><i />{trip.status}</span></td><td><span className={trip.status === "Задержка" ? "eta-late" : "eta"}>{trip.roadDistanceKm ? `${trip.roadDistanceKm.toLocaleString("ru-RU")} км` : trip.eta}</span><small className="route-distance">{trip.routeUpdatedAt ? "OSRM · маршрутный расчёт" : `Демо · ${trip.lastUpdateMinutes} мин назад`}</small></td><td><button className="row-menu" aria-label={`Открыть детали заказа ${trip.id}`} onClick={() => setActiveTripId(trip.id)}>ⓘ</button></td></tr>)}
                {sectionTrips.length === 0 && <tr><td className="empty-state" colSpan={6}>Ничего не найдено. Попробуйте другой запрос.</td></tr>}
              </tbody></table></div>
              <div className="table-footer"><span>{isOverview ? `Показано ${Math.min(sectionTrips.length, 8)} из ${trips.length} демо-записей` : `Всего ${sectionTrips.length} демо-заказов`}</span><button onClick={() => setActiveNav("Расчёт цены")}>К расчёту цены <span>→</span></button></div>
            </article>

            {isOverview && <article className="panel map-panel"><div className="panel-header map-header"><div><div className="panel-title-row"><h2>Схема маршрутов</h2><span className="map-status"><i /> {cloudMode?"Условные точки":"Демоданные"}</span></div><p>Нажми на рейс, чтобы открыть карточку · без GPS и дорожного масштаба</p></div><button className="more-button map-more" aria-label="Открыть раздел карты" onClick={() => setActiveNav("Карта")}>↗</button></div><RouteMap trips={trips} onSelectTrip={(trip)=>setActiveTripId(trip.id)} /><div className="map-legend"><span><i className="legend-dot blue-dot" /> Условный путь между городами</span><span className="map-legend-count">Не GPS</span></div></article>}
          </section>

          {activeNav === "Водители" && <section className="directory-grid">{demoDriverRoster.map((driver) => { const assigned = trips.filter((trip) => trip.driver === driver && !["Доставлен", "Отменён"].includes(trip.status)); const currentTrip = assigned[0]; return <article className="directory-card panel" key={driver}><div className="directory-avatar">{driver.split(" ").map((part) => part[0]).slice(0, 2).join("")}</div><div className="directory-main"><span className="directory-label">{currentTrip ? "ЗАНЯТ · ДЕМО" : "СВОБОДЕН · ДЕМО-ПУЛ"}</span><h2>{driver}</h2><p>{currentTrip ? `${assigned.length} незавершённых рейса · ${currentTrip.truck}` : "Пока не связан с активной поездкой и доступен для назначения."}</p>{currentTrip ? <button className="text-button" onClick={() => setActiveTripId(currentTrip.id)}>Открыть рейс {currentTrip.id} →</button> : <button className="text-button" onClick={() => setActiveNav("Заказы")}>К заказам без назначения →</button>}</div></article>; })}<article className="directory-card panel directory-note"><span className="metric-icon amber">!</span><div><h2>Без назначения</h2><p>{trips.filter((trip) => trip.status === "Не назначен").length} заказов ждут выбора водителя. До подтверждения проверь график, документы и допуски.</p><button className="secondary-action" onClick={() => setActiveNav("Заказы")}>К списку заказов</button></div></article></section>}

          {activeNav === "Автопарк" && <section className="directory-grid">{demoTruckRoster.map((truck) => { const assigned = trips.filter((trip) => trip.truck === truck && !["Доставлен", "Отменён"].includes(trip.status)); const currentTrip = assigned[0]; const type = demoAssignableTrucks.find((item) => item.name === truck)?.type ?? trips.find((trip) => trip.truck === truck)?.truckType ?? "Тип не задан"; return <article className="directory-card panel" key={truck}><div className="directory-avatar vehicle-avatar">▰</div><div className="directory-main"><span className="directory-label">{type} · {currentTrip ? "ЗАНЯТА" : "СВОБОДНА · ДЕМО"}</span><h2>{truck}</h2><p>{currentTrip ? `${assigned.length} незавершённых рейса · свободная ёмкость не измеряется` : "Не связана с активной поездкой; доступна в демонстрации."}</p>{currentTrip ? <button className="text-button" onClick={() => setActiveTripId(currentTrip.id)}>Открыть рейс {currentTrip.id} →</button> : <button className="text-button" onClick={() => setActiveNav("Заказы")}>К заказам без машины →</button>}</div></article>; })}<article className="directory-card panel directory-note"><span className="metric-icon amber">!</span><div><h2>Подбор по типу</h2><p>Калькулятор назначения скрывает занятые машины и предлагает только кузов, совпадающий с требованием заказа. Грузоподъёмность и объём пока не заданы.</p><button className="secondary-action" onClick={() => setActiveNav("Заказы")}>К заказам без машины</button></div></article></section>}

          {activeNav === "Карта" && <section className="panel map-page-panel"><div className="panel-header"><div><h2>Центральная Азия · обзорная схема</h2><p>Условные линии связывают города заказа; это не географическая карта, GPS или навигация.</p></div><button className="primary-button" onClick={() => setActiveNav("Расчёт цены")}>Рассчитать один маршрут →</button></div><RouteMap trips={trips} onSelectTrip={(trip)=>setActiveTripId(trip.id)} /><div className="map-attribution">Схема прототипа без картографических данных. Демо-положение не является местом реального грузовика.</div></section>}

          {activeNav === "Документы" && <section className="panel document-page"><div className="panel-header"><div><h2>Документы по заказам</h2><p>{cloudMode ? "Файлы загружаются в закрытое хранилище компании" : "Файлы сохраняются только в этом браузере; для команды понадобится облачное хранилище"}</p></div><span className="demo-tag">{cloudMode ? "ЗАЩИЩЁННОЕ ХРАНИЛИЩЕ" : "ЛОКАЛЬНЫЕ ФАЙЛЫ"}</span></div>{trips.map((trip) => <article className="document-row" key={trip.id}><span className={`document-mark ${trip.documentMissing ? "missing" : "checked"}`}>{trip.documentMissing ? "!" : "✓"}</span><div><strong>{trip.id} · {trip.customer}</strong><small>{trip.from} → {trip.to} · {trip.cargo}</small>{(trip.documents ?? []).map((file) => <button className="document-file-link" key={file.id} onClick={() => void downloadTripFile(file)}>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} МБ · скачать</button>)}</div><label className="document-upload-button">＋ Добавить файл<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => { void uploadTripDocument(trip, event.target.files?.[0]); event.currentTarget.value = ""; }} /></label></article>)}</section>}

          {activeNav === "Аналитика" && <section className="analytics-page"><div className="metric-grid"><article className="metric-card"><div className="metric-top"><span>Заказов всего</span><span className="metric-icon blue">▤</span></div><div className="metric-value">{trips.length}</div><div className="metric-foot">в демо-наборе</div></article><article className="metric-card"><div className="metric-top"><span>Назначено</span><span className="metric-icon green">✓</span></div><div className="metric-value">{trips.filter((trip) => trip.status !== "Не назначен" && trip.status !== "Отменён").length}</div><div className="metric-foot">за вычетом отменённых</div></article><article className="metric-card"><div className="metric-top"><span>Сигналы</span><span className="metric-icon amber">!</span></div><div className="metric-value">{issues.length}</div><div className="metric-foot">правила требуют проверки диспетчера</div></article></div><section className="panel status-analytics"><div className="panel-header"><div><h2>Распределение статусов</h2><p>Счётчики пересчитываются из демо-заказов</p></div></div>{tripStatuses.map((status) => { const count = trips.filter((trip) => trip.status === status).length; return <div className="status-bar-row" key={status}><span>{status}</span><div><i style={{ width: `${trips.length ? count / trips.length * 100 : 0}%` }} /></div><strong>{count}</strong></div>; })}</section><section className="activity-panel panel"><div className="panel-header"><div><h2>Журнал действий диспетчера</h2><p>Последние изменения только в этом браузере</p></div><span className="demo-tag">ЛОКАЛЬНО</span></div><div className="activity-list">{activity.length ? activity.map((entry) => <div className="activity-entry" key={entry.id}><span className="activity-dot" /><span>{entry.text}</span><time>{entry.at}</time></div>) : <p className="activity-empty">Пока нет записей.</p>}</div></section></section>}

          {activeNav === "Настройки" && <section className="settings-page"><div className="settings-section-heading"><span className="modal-kicker">ВНЕШНИЙ ВИД</span><h2>Тема интерфейса</h2><p>Выбери один из трёх режимов. Тема применяется ко всей платформе и сохраняется на этом устройстве.</p></div><div className="design-options">{(["atlas", "night", "signal"] as DesignTheme[]).map((theme) => <button key={theme} aria-pressed={design === theme} className={`design-option-card ${design === theme ? "chosen" : ""}`} onClick={() => setDesign(theme)}><span className={`design-mini-preview preview-${theme}`}><i /><i /><i /><b /></span><strong>{theme === "atlas" ? "По умолчанию · медь" : theme === "night" ? "Night Shift · стальной синий" : "Дневная · бирюзовый"}</strong><small>{theme === "atlas" ? "Светло-голубой фон и сдержанные медные акценты" : theme === "night" ? "Графитовая тема для комфортной работы вечером" : "Светлый интерфейс с прохладными бирюзовыми деталями"}</small><span className="design-choose-label">{design === theme ? "Активная тема" : "Применить тему →"}</span></button>)}</div><article className="settings-info-card"><span className="metric-icon blue">⌘</span><div><strong>Настройки рабочего пространства</strong><p>Язык, валюта, участники команды и уведомления появятся после подключения общего аккаунта. Сейчас заказы и настройки хранятся локально в этом браузере.</p></div></article></section>}

          <section className="cost-planner panel" hidden={activeNav !== "Расчёт цены"}><div className="panel-header"><div><h2>Калькулятор заказа</h2><p>Сначала выбери заказ: его маршрут, цена и сохранённая оценка будут связаны с карточкой</p></div><span className="demo-tag">ЧЕРНОВИК · ПРОВЕРЬ ПЕРЕД ОТПРАВКОЙ</span></div><CostPlanner trips={trips} onSave={saveTripEstimate} initialTripId={costFocusTripId} /></section>

          <section className="activity-panel panel" hidden={!isOverview}><div className="panel-header"><div><h2>Журнал действий диспетчера</h2><p>Для проверки, что уже взято в работу</p></div><span className="demo-tag">ТОЛЬКО ЭТОТ БРАУЗЕР</span></div><div className="activity-list">{activity.length ? activity.map((entry) => <div className="activity-entry" key={entry.id}><span className="activity-dot" /><span>{entry.text}</span><time>{entry.at}</time></div>) : <p className="activity-empty">Пока нет действий. Выбери несколько предупреждений и нажми «Взять в работу».</p>}</div></section>

          <footer className="demo-footer"><span><i /> {cloudMode?"Облачная база подключена":"Демонстрационный режим"}</span><span>{cloudMode?"Статусы и файлы связаны с рабочим пространством; координаты не являются live GPS.":"Учебные записи сохраняются только в этом браузере. GPS и общая база не подключены"} · <button onClick={() => setNotice(cloudMode?"Реальные координаты и дорожные обстоятельства не подключены. Система не утверждает, что отслеживает машину.":"Автоправила используют только демонстрационные поля. Они находят повод проверить рейс, но не подтверждают реальную задержку.")}>Подробнее</button></span></footer>
        </div>
      </section>

      {notice && <div className="toast" role="status"><span>✓</span>{notice}<button aria-label="Закрыть" onClick={() => setNotice("")}>×</button></div>}
      {activeTrip && <div className="modal-backdrop trip-detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveTripId(null); }}><section className="trip-detail-modal" role="dialog" aria-modal="true" aria-labelledby="trip-detail-title"><header className="trip-detail-header"><div><span className="modal-kicker">КАРТОЧКА ПЕРЕВОЗКИ · {cloudMode ? "БАЗА" : "ДЕМО"}</span><h2 id="trip-detail-title">{activeTrip.id} · {activeTrip.cargo}</h2><p>{activeTrip.customer}</p></div><div className="trip-header-actions"><button type="button" className="secondary-action" onClick={() => setEditingTrip(activeTrip)}>✏️ Изменить</button><button type="button" className="danger-button" onClick={() => void deleteTrip(activeTrip)}>🗑️ Удалить</button></div><button className="modal-close" onClick={() => setActiveTripId(null)} aria-label="Закрыть карточку">×</button></header><div className="trip-detail-route"><span>{activeTrip.from}</span><i>→</i><span>{activeTrip.to}</span><span className={`status-pill ${activeTrip.status === "В пути" ? "in-transit" : activeTrip.status === "Загрузка" ? "loading" : activeTrip.status === "Задержка" ? "delayed" : "assigned"}`}><i />{activeTrip.status}</span></div><div className="trip-quick-actions"><label>Статус<select value={activeTrip.status} onChange={(event) => updateTripStatus(activeTrip, event.target.value as TripStatus)}>{tripStatuses.map((status) => <option key={status} disabled={activeTrip.driver === "Не назначен" && status !== "Не назначен"}>{status}</option>)}</select></label><button type="button" className="secondary-action assignment-toggle" onClick={() => setAssignmentTripId((current) => current === activeTrip.id ? null : activeTrip.id)}>{activeTrip.driver === "Не назначен" ? "＋ Назначить машину и водителя" : "⇄ Изменить назначение"}</button><button type="button" className="secondary-action" onClick={() => recordDriverCheckin(activeTrip)}>＋ Демо-отметка водителя</button><button className="secondary-action" onClick={() => toggleDocument(activeTrip)}>{activeTrip.documentMissing ? "✓ Отметить CMR найденным" : "! Отметить CMR для проверки"}</button></div>{assignmentTripId === activeTrip.id && <form className="assignment-form" aria-label="Назначение водителя и машины" onSubmit={(event) => assignTrip(event, activeTrip)}><div className="assignment-form-head"><strong>Назначить на рейс {activeTrip.id}</strong><span>Нужен кузов: {activeTrip.truckType}</span></div><div className="form-row"><label>Свободный водитель<select name="driver" required defaultValue=""><option value="" disabled>Выбери водителя</option>{assignmentDriverOptions.map((driver) => <option key={driver} value={driver}>{driver}</option>)}</select></label><label>Совместимая машина<select name="truck" required defaultValue=""><option value="" disabled>Выбери машину</option>{assignmentTruckOptions.map((truck) => <option key={truck.name} value={truck.name}>{truck.name}</option>)}</select></label></div><p className="assignment-note">Занятые ресурсы скрыты. Демо-пул не учитывает расписание, грузоподъёмность и документы — проверь их перед реальным назначением.</p><div className="modal-actions"><button type="button" className="cancel-button" onClick={() => setAssignmentTripId(null)}>Отмена</button><button type="submit" className="primary-button" disabled={!assignmentDriverOptions.length || !assignmentTruckOptions.length}>Подтвердить назначение</button></div></form>}
<div className="trip-lifecycle"><div className="trip-lifecycle-heading"><strong>История перевозки</strong><span>{cloudMode ? "События из журнала компании" : "Демо-журнал этого браузера"}</span></div>{tripActivity.length ? <div className="trip-lifecycle-list">{tripActivity.map((entry) => <div className="activity-entry" key={entry.id}><span className="activity-dot"/><span>{entry.text}</span><time>{entry.at}</time></div>)}</div> : <p className="trip-lifecycle-empty">Событий пока нет. Назначение и смена этапа появятся в этой истории.</p>}</div>
<div className="trip-detail-grid"><article className="detail-card tracking-detail"><div className="detail-card-heading"><div><h3>Местоположение и прогноз</h3><p>Пример интерфейса отслеживания</p></div><span className="demo-tag">GPS НЕ ПОДКЛЮЧЁН</span></div><div className="demo-route-track"><span>{activeTrip.from}</span><i /><strong>{activeTrip.demoCheckpoint || "Нет демо-позиции"}</strong><i /><span>{activeTrip.to}</span></div><div className="detail-facts"><div><small>Последняя учебная запись</small><strong>{activeTrip.lastUpdateMinutes > 0 ? `${activeTrip.lastUpdateMinutes} мин назад` : activeTrip.demoCheckpoint?.includes("Подтверждение водителя") ? "сейчас · ручная демо-отметка" : "нет свежей записи"}</strong></div><div><small>Источник</small><strong>Синтетические демо-данные</strong></div><div><small>ETA из примера</small><strong>{activeTrip.eta} · без live-трафика</strong></div><div><small>Машина / водитель</small><strong>{activeTrip.truck} · {activeTrip.driver}</strong></div></div><p className="detail-disclaimer">Точка и время вымышлены для демонстрации. Это не координаты реальной машины и не GPS-трекинг.</p></article><article className="detail-card issue-detail"><div className="detail-card-heading"><div><h3>Проверка сигнала</h3><p>Объяснение по правилам демо, без подключённого ИИ</p></div><span className="rule-chip">ПРАВИЛО</span></div>{activeTripIssues.length ? activeTripIssues.map((issue) => <div className="issue-explanation" key={`${issue.trip.id}:${issue.title}`}><strong>{issue.title}</strong><p><b>Почему появилось:</b> {issue.detail}. Это условие найдено в демонстрационной записи, а не подтверждено внешним источником.</p><p><b>Что проверить:</b></p><ul>{issue.trip.status === "Задержка" ? <><li>Связаться с водителем безопасным способом и уточнить фактическую причину задержки.</li><li>Проверить реальное состояние дороги и возможный объезд; не менять маршрут по этому демо-сигналу.</li><li>После подтверждения вручную обновить ETA и сообщить компании.</li></> : issue.title.includes("документы") ? <><li>Уточнить у ответственного, загружен ли действительный комплект CMR.</li><li>Сверить документ и требования конкретной перевозки; отметка в приложении сама по себе не подтверждает юридическую действительность.</li></> : issue.title.includes("Не назначены") ? <><li>Подобрать машину нужного типа и достаточной вместимости.</li><li>Проверить, что машина и водитель не назначены на другой рейс в это же время.</li></> : <><li>Запросить у водителя обновление через согласованный канал.</li><li>Если координаты должны приходить от трекера, проверить подключение и время последнего сигнала.</li><li>До получения свежих данных считать ETA ненадёжным.</li></>}</ul></div>) : <div className="detail-no-issues">Демо-правила не нашли сигналов для этой записи. Это не означает, что реальный рейс проверен.</div>}</article></div>{activeTrip.estimate?.fuelPricePerLiter ? <div className="saved-price-strip"><div><span>СОХРАНЁННАЯ ОЦЕНКА · {activeTrip.estimate.currency ?? "валюта не задана"}</span><strong>{estimateTripTotal(activeTrip).toLocaleString("ru-RU", { maximumFractionDigits: 2 })}</strong><small>{activeTrip.roadDistanceKm ?? activeTrip.estimate.distanceKm} км · {activeTrip.estimate.fuelType ?? "топливо"} · цена проверена: {activeTrip.estimate.fuelPriceCheckedAt || "дата не указана"}</small></div><button className="secondary-action" onClick={() => { setCostFocusTripId(activeTrip.id); setActiveTripId(null); setActiveNav("Расчёт цены"); }}>Обновить расчёт →</button></div> : <div className="saved-price-strip empty-price"><span>Стоимость ещё не рассчитана</span><button className="secondary-action" onClick={() => { setCostFocusTripId(activeTrip.id); setActiveTripId(null); setActiveNav("Расчёт цены"); }}>Рассчитать для этого заказа →</button></div>}<div className="trip-detail-footer"><span>Любые изменения маршрута или заказа должны подтверждаться диспетчером.</span>{activeTripIssues.length > 0 && <button className="bulk-action" onClick={() => { handleIssuesForTrips([activeTrip.id]); setActiveTripId(null); }}>Взять сигналы в работу</button>}</div></section></div>}
      {showAddDriver && <div className="modal-backdrop" onMouseDown={(event)=>{if(event.target===event.currentTarget)setShowAddDriver(false);}}><section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="add-driver-title"><div className="modal-heading"><div><span className="modal-kicker">КОМАНДА</span><h2 id="add-driver-title">Добавить водителя</h2><p>Запиши контакт и номер удостоверения для назначения рейса.</p></div><button className="modal-close" onClick={()=>setShowAddDriver(false)} aria-label="Закрыть">×</button></div><form onSubmit={addDriver}><label>Имя и фамилия<input required name="name" minLength={2} placeholder="Например, Тимур Каримов" /></label><label>Телефон<input name="phone" type="tel" placeholder="+7 ..." /></label><label>Водительское удостоверение<input name="license" placeholder="Номер документа" /></label><div className="modal-actions"><button type="button" className="cancel-button" onClick={()=>setShowAddDriver(false)}>Отмена</button><button className="primary-button">Сохранить водителя</button></div></form></section></div>}
      {showAddTruck && <div className="modal-backdrop" onMouseDown={(event)=>{if(event.target===event.currentTarget)setShowAddTruck(false);}}><section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="add-truck-title"><div className="modal-heading"><div><span className="modal-kicker">АВТОПАРК</span><h2 id="add-truck-title">Добавить машину</h2><p>Добавь сведения, чтобы подбирать совместимый транспорт.</p></div><button className="modal-close" onClick={()=>setShowAddTruck(false)} aria-label="Закрыть">×</button></div><form onSubmit={addTruck}><div className="form-row"><label>Марка<input required name="brand" placeholder="Volvo" /></label><label>Модель<input required name="model" placeholder="FH" /></label></div><label>Госномер / номер парка<input required name="number" placeholder="01 A 123 BC" /></label><div className="form-row"><label>Тип кузова<select name="type" defaultValue="Тент"><option>Тент</option><option>Рефрижератор</option><option>Цистерна</option><option>Контейнер</option></select></label><label>Грузоподъёмность, тонн<input name="capacity" type="number" min="0" step="0.1" /></label></div><div className="form-row"><label>Пробег, км<input name="mileage" type="number" min="0" /></label><label>ТО до<input name="maintenance" type="date" /></label></div><div className="modal-actions"><button type="button" className="cancel-button" onClick={()=>setShowAddTruck(false)}>Отмена</button><button className="primary-button">Сохранить машину</button></div></form></section></div>}
      {showCreate && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCreate(false); }}><section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="create-title"><div className="modal-heading"><div><span className="modal-kicker">НОВАЯ ПЕРЕВОЗКА</span><h2 id="create-title">Создать заказ</h2><p>Добавь параметры груза и срок доставки для подбора машины.</p></div><button className="modal-close" onClick={() => setShowCreate(false)} aria-label="Закрыть">×</button></div><form onSubmit={createTrip}><datalist id="central-asia-cities"><option>Алматы</option><option>Астана</option><option>Шымкент</option><option>Тараз</option><option>Туркестан</option><option>Ташкент</option><option>Самарканд</option><option>Бухара</option><option>Андижан</option><option>Бишкек</option><option>Ош</option><option>Душанбе</option></datalist><label>Груз<input required name="cargo" placeholder="Например, электроника" /></label><div className="form-row"><label>Откуда<input required name="from" list="central-asia-cities" placeholder="Город отправления" /></label><label>Куда<input required name="to" list="central-asia-cities" placeholder="Город доставки" /></label></div><label>Клиент<input name="customer" placeholder="Название компании-клиента" /></label><div className="form-row"><label>Дата и время загрузки<input name="pickup" type="datetime-local" /></label><label>Срок доставки<input name="deliveryDate" type="datetime-local" /></label></div><label>Промежуточные точки<textarea name="stops" rows={2} placeholder="Город или адрес на каждой строке" /></label><div className="form-row"><label>Вес, тонн<input name="weight" type="number" min="0" step="0.1" placeholder="Например, 12.5" /></label><label>Объём, м³<input name="volume" type="number" min="0" step="0.1" placeholder="Например, 48" /></label></div><div className="form-row"><label>Требуемый кузов<select name="truckType" defaultValue="Тент"><option>Тент</option><option>Рефрижератор</option><option>Цистерна</option><option>Контейнер</option></select></label><label>Бюджет / цена перевозки<input name="price" type="number" min="0" step="1" placeholder="В валюте расчёта" /></label></div><label>Особые условия<textarea name="notes" rows={3} placeholder="Температура, инструкции диспетчеру" /></label><div className="modal-note"><span>i</span>Точки сохраняются в заявке, но дорожный маршрут для них пока не рассчитывается автоматически. Вес учитывается при демо-подборе машины.</div><div className="modal-actions"><button type="button" className="cancel-button" onClick={() => setShowCreate(false)}>Отмена</button><button type="submit" className="primary-button">Создать заказ <span>→</span></button></div></form></section></div>}
      {editingTrip && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditingTrip(null); }}><section className="create-modal" role="dialog" aria-modal="true" aria-labelledby="edit-title"><div className="modal-heading"><div><span className="modal-kicker">РЕДАКТИРОВАНИЕ</span><h2 id="edit-title">Изменить заказ {editingTrip.id}</h2><p>Обнови параметры груза, маршрут или ставку перевозки.</p></div><button className="modal-close" onClick={() => setEditingTrip(null)} aria-label="Закрыть">×</button></div><form onSubmit={(e) => void updateTrip(e, editingTrip)}><label>Груз<input required name="cargo" defaultValue={editingTrip.cargo} /></label><div className="form-row"><label>Откуда<input required name="from" list="central-asia-cities" defaultValue={editingTrip.from} /></label><label>Куда<input required name="to" list="central-asia-cities" defaultValue={editingTrip.to} /></label></div><label>Клиент<input name="customer" defaultValue={editingTrip.customer} /></label><div className="form-row"><label>Дата и время загрузки<input name="pickup" type="datetime-local" defaultValue={editingTrip.pickup && !isNaN(new Date(editingTrip.pickup).getTime()) ? new Date(editingTrip.pickup).toISOString().slice(0, 16) : ""} /></label><label>Срок доставки<input name="deliveryDate" type="datetime-local" defaultValue={editingTrip.deliveryDate && !isNaN(new Date(editingTrip.deliveryDate).getTime()) ? new Date(editingTrip.deliveryDate).toISOString().slice(0, 16) : ""} /></label></div><label>Промежуточные точки<textarea name="stops" rows={2} defaultValue={(editingTrip.intermediateStops ?? []).join("\n")} placeholder="Город или адрес на каждой строке" /></label><div className="form-row"><label>Вес, тонн<input name="weight" type="number" min="0" step="0.1" defaultValue={editingTrip.cargoWeightTons || ""} /></label><label>Объём, м³<input name="volume" type="number" min="0" step="0.1" defaultValue={editingTrip.cargoVolumeM3 || ""} /></label></div><div className="form-row"><label>Требуемый кузов<select name="truckType" defaultValue={editingTrip.truckType}><option>Тент</option><option>Рефрижератор</option><option>Цистерна</option><option>Контейнер</option></select></label><label>Бюджет / цена перевозки<input name="price" type="number" min="0" step="1" defaultValue={editingTrip.price || ""} /></label></div><label>Особые условия<textarea name="notes" rows={3} defaultValue={editingTrip.notes || ""} /></label><div className="modal-actions"><button type="button" className="cancel-button" onClick={() => setEditingTrip(null)}>Отмена</button><button type="submit" className="primary-button">Сохранить изменения</button></div></form></section></div>}
    </main>
  );
}
