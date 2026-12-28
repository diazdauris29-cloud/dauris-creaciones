"use client";

import { useEffect, useState } from "react";
import { createClient } from "../lib/supabase/client";
import CustomersModule from "./components/CustomersModule";
import OrdersModule from "./components/OrdersModule";
import FramesModule from "./components/FramesModule";

const navigation = [
  { id: "inicio", icon: "◈", label: "Inicio" },
  { id: "clientes", icon: "♙", label: "Clientes" },
  { id: "pedidos", icon: "▤", label: "Pedidos" },
  { id: "turnos", icon: "▣", label: "Turnos" },
  { id: "entregas", icon: "⇧", label: "Entregas" },
];

const initialStats = [
  {
    label: "Pedidos recibidos",
    value: 0,
    detail: "Pedidos recién recibidos",
    icon: "▤",
    color: "blue",
    status: "Recibido",
  },
  {
    label: "Pendientes",
    value: 0,
    detail: "Trabajos pendientes",
    icon: "◷",
    color: "purple",
    status: "Pendiente",
  },
  {
    label: "En diseño",
    value: 0,
    detail: "Trabajos en diseño",
    icon: "✎",
    color: "blue",
    status: "En diseño",
  },
  {
    label: "En producción",
    value: 0,
    detail: "Trabajos en producción",
    icon: "⚙",
    color: "orange",
    status: "En producción",
  },
  {
    label: "Terminados",
    value: 0,
    detail: "Listos para entregar",
    icon: "✓",
    color: "green",
    status: "Terminado",
  },
  {
    label: "Entregados",
    value: 0,
    detail: "Trabajos entregados",
    icon: "⇧",
    color: "green",
    status: "Entregado",
  },
  {
    label: "Cancelados",
    value: 0,
    detail: "Pedidos cancelados",
    icon: "×",
    color: "purple",
    status: "Cancelado",
  },
];

function DeliveriesPanel({ initialFilter = "Terminado" }) {
  const [deliveries, setDeliveries] = useState([]);
  const [filterStatus, setFilterStatus] = useState(initialFilter);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [viewingPhotos, setViewingPhotos] = useState([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [message, setMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  async function loadDeliveries() {
    setLoading(true);
    setErrorMsg("");

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("orders")
        .select(
          "id, order_number, order_type, customer_name, status, price, deposit, delivery_method, delivery_date, created_at"
        )
        .in("status", ["Terminado", "Entregado"])
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) throw error;
      setDeliveries(data || []);
    } catch (err) {
      setErrorMsg(err.message || "No se pudieron cargar las entregas.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDeliveries();
  }, []);

  async function openDetails(item) {
    setViewing(item);
    setViewingPhotos([]);
    setDetailError("");
    setLoadingDetails(true);

    try {
      const supabase = createClient();

      const { data: full, error: orderError } = await supabase
        .from("orders")
        .select("*")
        .eq("id", item.id)
        .single();

      if (orderError) throw orderError;
      setViewing(full);

      const { data: photoRows, error: photoError } = await supabase
        .from("order_photos")
        .select("id,storage_path,description,created_at")
        .eq("order_id", item.id)
        .order("created_at", { ascending: true });

      if (photoError) throw photoError;

      const withUrls = await Promise.all(
        (photoRows || []).map(async (photo) => {
          const { data: signed } = await supabase.storage
            .from("pedido-fotos")
            .createSignedUrl(photo.storage_path, 3600);

          return { ...photo, url: signed?.signedUrl || null };
        })
      );

      setViewingPhotos(withUrls);
    } catch (err) {
      setDetailError(err.message || "No se pudieron cargar los detalles.");
    } finally {
      setLoadingDetails(false);
    }
  }

  function closeDetails() {
    setViewing(null);
    setViewingPhotos([]);
    setDetailError("");
  }

  function formatMoney(value) {
    return Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function formatDateTime(value) {
    if (!value) return "—";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-DO");
  }

  async function handleMarkDelivered(order) {
    setBusyId(order.id);
    setMessage("");
    setErrorMsg("");

    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc(
        "deliver_and_archive_order",
        { p_order_id: order.id }
      );

      if (error) throw error;

      if (data && data.success === false) {
        throw new Error(data.message || "No se pudo completar la entrega.");
      }

      setMessage(
        `Pedido entregado (${order.order_type || "Trabajo"} - ${order.customer_name || "Cliente"}). Lo encontrarás en Entregados.`
      );
      await loadDeliveries();
    } catch (err) {
      setErrorMsg(err.message || "No se pudo completar la entrega.");
    } finally {
      setBusyId(null);
    }
  }

  const filtered = deliveries.filter((item) => {
    const matchesStatus =
      filterStatus === "Todos" ? true : item.status === filterStatus;
    const q = search.trim().toLowerCase();
    const matchesSearch = !q
      ? true
      : (item.customer_name || "").toLowerCase().includes(q) ||
        (item.order_type || "").toLowerCase().includes(q) ||
        String(item.order_number || "").toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="module-content">
      <section className="panel" style={{ padding: "20px" }}>
        <div className="panel-heading" style={{ marginBottom: "16px" }}>
          <div>
            <span className="eyebrow">DESPACHO Y ENTREGA</span>
            <h3>Control de entregas</h3>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "10px",
            flexWrap: "wrap",
            marginBottom: "14px",
          }}
        >
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filtrar entregas"
            style={{
              backgroundColor: "#0b1220",
              color: "#f8fafc",
              colorScheme: "dark",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "1px solid rgba(148,163,184,0.25)",
            }}
          >
            <option
              value="Terminado"
              style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}
            >
              Listos para entregar (Terminado)
            </option>
            <option
              value="Entregado"
              style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}
            >
              Entregados
            </option>
            <option
              value="Todos"
              style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}
            >
              Todos
            </option>
          </select>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por cliente o tipo (Sneakers / Tufting)..."
            style={{
              flex: 1,
              minWidth: "220px",
              backgroundColor: "#0b1220",
              color: "#f8fafc",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "1px solid rgba(148,163,184,0.25)",
            }}
          />
        </div>

        {message && (
          <div className="module-notice" style={{ marginBottom: "12px" }}>
            {message}
          </div>
        )}
        {errorMsg && (
          <div className="module-notice" style={{ marginBottom: "12px" }}>
            Error: {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="empty-state">
            <strong>Cargando entregas...</strong>
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            <strong>No hay pedidos en este filtro</strong>
            <p>
              Cuando un pedido pase a Terminado, aparecerá aquí listo para
              entregar.
            </p>
          </div>
        ) : (
          <div style={{ display: "grid", gap: "10px" }}>
            {filtered.map((item) => {
              const balance = Math.max(
                0,
                Number(item.price || 0) - Number(item.deposit || 0)
              );
              return (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "12px",
                    flexWrap: "wrap",
                    padding: "14px",
                    borderRadius: "10px",
                    backgroundColor: "rgba(15, 23, 42, 0.65)",
                    border: "1px solid rgba(148, 163, 184, 0.18)",
                  }}
                >
                  <div>
                    <strong>
                      {item.order_type || "Trabajo"} —{" "}
                      {item.customer_name || "Cliente"}
                    </strong>
                    <div
                      style={{
                        fontSize: "0.9rem",
                        opacity: 0.85,
                        marginTop: "4px",
                      }}
                    >
                      Estado: <strong>{item.status}</strong> · Entrega:{" "}
                      {item.delivery_method || "Retiro en local"} · Balance
                      pendiente: <strong>RD$ {balance.toFixed(2)}</strong>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => openDetails(item)}
                      style={{
                        minHeight: "40px",
                        padding: "8px 16px",
                        borderRadius: "10px",
                        border: "1px solid rgba(148,163,184,0.3)",
                        background: "#1e293b",
                        color: "#f8fafc",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      Ver
                    </button>

                    {item.status !== "Entregado" && (
                      <button
                        type="button"
                        className="primary-button"
                        disabled={busyId === item.id}
                        onClick={() => handleMarkDelivered(item)}
                      >
                        {busyId === item.id ? "Guardando..." : "Marcar Entregado"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {viewing && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10000,
            background: "rgba(0,0,0,0.78)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "14px",
          }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "760px",
              maxHeight: "92vh",
              overflowY: "auto",
              background: "#111827",
              color: "#f8fafc",
              border: "1px solid rgba(148,163,184,0.25)",
              borderRadius: "18px",
              padding: "22px",
              boxShadow: "0 25px 80px rgba(0,0,0,0.55)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "14px",
              }}
            >
              <h3 style={{ margin: 0 }}>
                Detalle del pedido
                {viewing.order_number ? ` #${viewing.order_number}` : ""}
              </h3>
              <button
                type="button"
                onClick={closeDetails}
                style={{
                  minHeight: "44px",
                  border: "1px solid rgba(148,163,184,0.3)",
                  borderRadius: "10px",
                  padding: "10px 16px",
                  cursor: "pointer",
                  fontWeight: 700,
                  background: "#1e293b",
                  color: "#fff",
                }}
              >
                Cerrar ✕
              </button>
            </div>

            <p><strong>Cliente:</strong> {viewing.customer_name || "No disponible"}</p>
            <p><strong>Tipo:</strong> {viewing.order_type || "—"}</p>
            <p><strong>Estado:</strong> {viewing.status}</p>
            <p><strong>Descripción:</strong> {viewing.description || "Sin descripción"}</p>
            <p>
              <strong>Medidas:</strong> {viewing.width ?? "—"} × {viewing.height ?? "—"} ·{" "}
              <strong>Cantidad:</strong> {viewing.quantity ?? "—"}
            </p>
            <p>
              <strong>Precio:</strong> RD$ {formatMoney(viewing.price)} ·{" "}
              <strong>Adelanto:</strong> RD$ {formatMoney(viewing.deposit)} ·{" "}
              <strong>Balance:</strong> RD${" "}
              {formatMoney(
                Math.max(0, Number(viewing.price || 0) - Number(viewing.deposit || 0))
              )}
            </p>
            <p>
              <strong>Entrega:</strong> {viewing.delivery_method || "Retiro en local"} ·{" "}
              {viewing.delivery_date || "Sin fecha"}
            </p>
            <p><strong>Pedido registrado:</strong> {formatDateTime(viewing.created_at)}</p>
            <p>
              <strong>
                {viewing.status === "Entregado"
                  ? "Entregado / última actualización:"
                  : "Última actualización:"}
              </strong>{" "}
              {formatDateTime(viewing.updated_at)}
            </p>

            {detailError && (
              <p style={{ color: "#fca5a5" }}>Error: {detailError}</p>
            )}

            {loadingDetails ? (
              <p style={{ color: "#94a3b8" }}>Cargando detalles y fotografías...</p>
            ) : viewingPhotos.length > 0 ? (
              <div>
                <strong>Fotografías de referencia</strong>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))",
                    gap: "10px",
                    marginTop: "10px",
                  }}
                >
                  {viewingPhotos.map((photo) =>
                    photo.url ? (
                      <a
                        key={photo.id}
                        href={photo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          border: "1px solid rgba(148,163,184,0.3)",
                          borderRadius: "8px",
                          overflow: "hidden",
                          background: "#090d16",
                          display: "block",
                        }}
                      >
                        <img
                          src={photo.url}
                          alt={photo.description || "Foto"}
                          style={{
                            width: "100%",
                            height: "100px",
                            objectFit: "cover",
                            display: "block",
                          }}
                        />
                      </a>
                    ) : null
                  )}
                </div>
              </div>
            ) : (
              !detailError && (
                <p style={{ color: "#94a3b8" }}>Este pedido no tiene fotografías.</p>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const [active, setActive] = useState("inicio");
  const [menuOpen, setMenuOpen] = useState(false);
  const [orderStatusFilter, setOrderStatusFilter] = useState("Todos");
  const [deliveriesFilter, setDeliveriesFilter] = useState("Terminado");

  const [stats, setStats] = useState(initialStats);
  const [recentOrders, setRecentOrders] = useState([]);
  const [loadingDashboard, setLoadingDashboard] = useState(true);
  const [dashboardError, setDashboardError] = useState("");

  function openOrdersWithFilter(filter) {
    if (filter === "Entregado") {
      // Los entregados ya no se listan en Pedidos: viven en Entregas > Entregados
      setDeliveriesFilter("Entregado");
      setActive("entregas");
      setMenuOpen(false);
      return;
    }

    setOrderStatusFilter(filter);
    setActive("pedidos");
    setMenuOpen(false);
  }

  useEffect(() => {
    if (active !== "inicio") return;

    let mounted = true;

    async function loadDashboard() {
      setLoadingDashboard(true);
      setDashboardError("");

      try {
        const supabase = createClient();

        const { data, error } = await supabase
          .from("orders")
          .select("id, order_number, status, created_at")
          .order("created_at", { ascending: false })
          .limit(200);

        if (error) throw error;
        if (!mounted) return;

        const orders = data || [];

        const counts = {
          Recibido: 0,
          Pendiente: 0,
          "En diseño": 0,
          "En producción": 0,
          Terminado: 0,
          Entregado: 0,
          Cancelado: 0,
        };

        orders.forEach((order) => {
          if (Object.prototype.hasOwnProperty.call(counts, order.status)) {
            counts[order.status] += 1;
          }
        });

        setStats(
          initialStats.map((stat) => ({
            ...stat,
            value: counts[stat.status] || 0,
          }))
        );

        setRecentOrders(orders.slice(0, 5));
      } catch (error) {
        console.error("Error cargando el dashboard:", error);

        if (mounted) {
          setDashboardError(
            error.message || "No se pudieron cargar los datos."
          );
        }
      } finally {
        if (mounted) setLoadingDashboard(false);
      }
    }

    loadDashboard();

    return () => {
      mounted = false;
    };
  }, [active]);

  const current = navigation.find((item) => item.id === active);

  function formatDate(date) {
    if (!date) return "";

    return new Date(date).toLocaleDateString("es-DO", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  return (
    <main className="app-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-logo">
            <img
              src="/logo-sneakers.png"
              alt="Dauris Creaciones"
              width={100}
              height={100}
            />
          </div>

          <div className="brand-text">
            <strong>DAURIS CREACIONES</strong>
            <span>SNEAKERS Y TUFTING</span>
          </div>

          <button
            className="close-menu"
            onClick={() => setMenuOpen(false)}
            aria-label="Cerrar menú"
          >
            ×
          </button>
        </div>

        <div className="menu-caption">MENÚ PRINCIPAL</div>

        <nav className="navigation">
          {navigation.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${active === item.id ? "active" : ""}`}
              onClick={() => {
                setDeliveriesFilter("Terminado");
                setActive(item.id);
                setMenuOpen(false);

                if (item.id === "pedidos") {
                  setOrderStatusFilter("Todos");
                }
              }}
            >
              <span className="nav-icon">{item.icon}</span>
              <span>{item.label}</span>
              {active === item.id && <span className="active-mark" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="connection">
            <span className="connection-dot" />
            <span>Sistema preparado</span>
          </div>
          <div className="version">DAURIS CREACIONES · ADMINISTRACIÓN</div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu"
              onClick={() => setMenuOpen(true)}
              aria-label="Abrir menú"
            >
              ☰
            </button>

            <div>
              <span className="eyebrow">SISTEMA DE GESTIÓN</span>
              <h1>{active === "inicio" ? "Panel principal" : current?.label}</h1>
            </div>
          </div>

          <div className="topbar-right">
            <div className="status-pill">
              <span className="connection-dot" />
              En línea
            </div>

            <div className="profile">
              <div className="profile-avatar">DC</div>
              <div className="profile-info">
                <strong>Administrador</strong>
                <span>Acceso directo</span>
              </div>
            </div>
          </div>
        </header>

        {active === "inicio" ? (
          <div className="dashboard-content">
            <section className="welcome-banner">
              <div className="welcome-copy">
                <span className="welcome-tag">BIENVENIDO AL SISTEMA</span>

                <h2>Tu negocio, bajo control.</h2>

                <p>
                  Administra tus clientes, pedidos y turnos desde un solo lugar.
                </p>

                <button
                  className="primary-button"
                  onClick={() => {
                    setOrderStatusFilter("Todos");
                    setActive("pedidos");
                  }}
                >
                  <span>＋</span> Explorar pedidos
                </button>
              </div>

              <div className="banner-decoration">
                <div className="banner-ring ring-one" />
                <div className="banner-ring ring-two" />
                <div className="banner-logos" style={{ display: "flex", gap: "10px", alignItems: "center" }}><img src="/logo-sneakers.png" alt="Dauris Sneakers" style={{ width: "54px", height: "54px", objectFit: "contain", borderRadius: "12px" }} /><img src="/logo-tufting.png" alt="Dauris Tufting" style={{ width: "54px", height: "54px", objectFit: "contain", borderRadius: "12px" }} /></div>
              </div>
            </section>

            <div className="section-heading">
              <div>
                <span className="eyebrow">RESUMEN DEL NEGOCIO</span>
                <h2>Vista general</h2>
              </div>

              <span className="today-label">
                {loadingDashboard ? "Actualizando..." : "Datos reales"}
              </span>
            </div>

            {dashboardError && (
              <div className="module-notice">
                No se pudieron cargar los datos: {dashboardError}
              </div>
            )}

            <section className="stats-grid">
              {stats.map((stat) => (
                <button
                  type="button"
                  className="stat-card"
                  key={stat.label}
                  onClick={() => openOrdersWithFilter(stat.status)}
                  aria-label={`Ver ${stat.label}: ${stat.value} pedidos`}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    cursor: "pointer",
                    font: "inherit",
                  }}
                >
                  <div className={`stat-icon ${stat.color}`}>{stat.icon}</div>

                  <span className="stat-label">{stat.label}</span>

                  <strong className="stat-value">
                    {loadingDashboard ? "—" : stat.value}
                  </strong>

                  <span className="stat-detail">{stat.detail}</span>
                </button>
              ))}
            </section>

            <div className="lower-grid">
              <section className="panel quick-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">ACCESO RÁPIDO</span>
                    <h3>Herramientas principales</h3>
                  </div>
                </div>

                <div className="quick-grid">
                  {[
                    {
                      id: "clientes",
                      icon: "♙",
                      label: "Nuevo cliente",
                    },
                    {
                      id: "pedidos",
                      icon: "＋",
                      label: "Crear pedido",
                    },
                    {
                      id: "turnos",
                      icon: "▣",
                      label: "Turnos",
                    },
                    {
                      id: "entregas",
                      icon: "⇧",
                      label: "Entregas",
                    },
                  ].map((item) => (
                    <button
                      className="quick-action"
                      key={item.id}
                      onClick={() => {
                        if (item.id === "pedidos") {
                          setOrderStatusFilter("Todos");
                        }
                        setDeliveriesFilter("Terminado");
                setActive(item.id);
                      }}
                    >
                      <span>{item.icon}</span>
                      <strong>{item.label}</strong>
                      <small>Acceder →</small>
                    </button>
                  ))}
                </div>
              </section>

              <section className="panel activity-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">MOVIMIENTOS</span>
                    <h3>Actividad reciente</h3>
                  </div>
                </div>

                {loadingDashboard ? (
                  <div className="empty-state">
                    <div className="empty-icon">◷</div>
                    <strong>Cargando actividad...</strong>
                  </div>
                ) : recentOrders.length === 0 ? (
                  <div className="empty-state">
                    <div className="empty-icon">◷</div>
                    <strong>Todavía no hay pedidos registrados</strong>
                    <p>
                      Cuando registres pedidos, aquí aparecerá la actividad del
                      negocio.
                    </p>
                  </div>
                ) : (
                  <div className="recent-orders">
                    {recentOrders.map((order) => (
                      <div className="recent-order" key={order.id}>
                        <div className="recent-order-icon">▤</div>

                        <div className="recent-order-info">
                          <strong>Pedido #{order.order_number}</strong>
                          <span>Estado: {order.status}</span>
                          <small>{formatDate(order.created_at)}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <footer className="dashboard-footer">
              <span>Dauris Creaciones</span>
              <span>Somos SNEAKERS Y TUFTING sin límites.</span>
            </footer>
          </div>
        ) : active === "pedidos" ? (
          <div className="orders-module-content">
            <OrdersModule initialStatusFilter={orderStatusFilter} />
          </div>
        ) : active === "turnos" ? (
          <div className="frames-module-content">
            <FramesModule />
          </div>
        ) : active === "clientes" ? (
          <div className="customers-module-content">
            <CustomersModule />
          </div>
        ) : (
          <DeliveriesPanel initialFilter={deliveriesFilter} />
        )}
      </section>
    </main>
  );
}
