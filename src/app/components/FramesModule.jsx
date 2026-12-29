"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const STATUS_OPTIONS = [
  "Recibido",
  "Pendiente",
  "En diseño",
  "En producción",
  "Terminado",
  "Entregado",
  "Cancelado"
];

const ORDER_TYPES = [
  { value: "Sneakers", label: "Sneakers" },
  { value: "Tufting", label: "Tufting" }
];

function normalizeStatus(status) {
  return status === "En proceso" ? "En producción" : status;
}

function getTypeLabel(type) {
  return ORDER_TYPES.find(item => item.value === type)?.label || type || "Sneakers";
}

function formatDate(date) {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("es-DO");
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString("es-DO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export default function FramesModule() {
  const supabase = createClient();

  const [frames, setFrames] = useState([]);
  const [typeFilter, setTypeFilter] = useState("Todos");
  const [statusFilter, setStatusFilter] = useState("Todos");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [message, setMessage] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  const [selectedFrame, setSelectedFrame] = useState(null);
  const [detailPhotos, setDetailPhotos] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [photoViewerIndex, setPhotoViewerIndex] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const hasLoadedRef = useRef(false);

  function sortFrames(list) {
    return list.sort((a, b) => {
      const aCanceled = a.status === "Cancelado" ? 1 : 0;
      const bCanceled = b.status === "Cancelado" ? 1 : 0;
      if (aCanceled !== bCanceled) return aCanceled - bCanceled;

      if (a.order_type !== b.order_type) {
        return a.order_type.localeCompare(b.order_type);
      }

      if ((a.turn_number || 0) !== (b.turn_number || 0)) {
        return (a.turn_number || 0) - (b.turn_number || 0);
      }

      return new Date(a.created_at) - new Date(b.created_at);
    });
  }

  // Carga rapida: turnos + pedido + cliente en UNA sola consulta.
  // Si por cualquier motivo falla, usa el metodo anterior (3 consultas seguidas).
  async function loadFrames() {
    if (!hasLoadedRef.current) setLoading(true);
    setError("");

    try {
      const { data: rows, error: fastError } = await supabase
        .from("frame_queue")
        .select(`
          id, turn_number, order_id, status, created_at, order_type,
          orders (
            id, order_number, description, width, height, quantity,
            order_type, customer_id, customer_name, price, deposit, status,
            delivery_method, delivery_date, created_at,
            customers ( id, name, phone, address, notes )
          )
        `)
        .in("order_type", ["Sneakers", "Tufting"])
        .order("order_type", { ascending: true })
        .order("turn_number", { ascending: true })
        .order("created_at", { ascending: true });

      if (fastError) throw fastError;

      const enriched = sortFrames(
        (rows || []).map(row => {
          const { orders: embedded, ...frame } = row;
          const orderRow = Array.isArray(embedded) ? embedded[0] : embedded;
          const { customers: customerRow, ...order } = orderRow || {};
          const customer = Array.isArray(customerRow) ? customerRow[0] : customerRow;
          const effectiveStatus = normalizeStatus(orderRow?.status || frame.status);

          return {
            ...frame,
            order_type: frame.order_type || orderRow?.order_type || "Sneakers",
            status: effectiveStatus,
            orders: orderRow
              ? {
                  ...order,
                  status: effectiveStatus,
                  customers: customer || null
                }
              : null
          };
        })
      );

      setFrames(enriched);

      setSelectedFrame(current => {
        if (!current) return current;
        return enriched.find(item => item.id === current.id) || null;
      });

      hasLoadedRef.current = true;
      setLoading(false);
    } catch {
      await loadFramesSequential();
      hasLoadedRef.current = true;
    }
  }

  async function loadFramesSequential() {
    setLoading(true);
    setError("");

    const { data: queue, error: queueError } = await supabase
      .from("frame_queue")
      .select("id, turn_number, order_id, status, created_at, order_type")
      .in("order_type", ["Sneakers", "Tufting"])
      .order("order_type", { ascending: true })
      .order("turn_number", { ascending: true })
      .order("created_at", { ascending: true });

    if (queueError) {
      setError("No se pudieron cargar los turnos: " + queueError.message);
      setFrames([]);
      setLoading(false);
      return;
    }

    if (!queue || queue.length === 0) {
      setFrames([]);
      setLoading(false);
      return;
    }

    const orderIds = [...new Set(queue.map(frame => frame.order_id))];

    const { data: orders, error: ordersError } = await supabase
      .from("orders")
      .select(`
        id,
        order_number,
        description,
        width,
        height,
        quantity,
        order_type,
        customer_id,
        customer_name,
        price,
        deposit,
        status,
        delivery_method,
        delivery_date,
        created_at
      `)
      .in("id", orderIds);

    if (ordersError) {
      setFrames(queue);
      setError(
        "Los turnos cargaron, pero no se pudieron consultar los pedidos: " +
        ordersError.message
      );
      setLoading(false);
      return;
    }

    const customerIds = [
      ...new Set((orders || []).map(order => order.customer_id).filter(Boolean))
    ];

    let customers = [];

    if (customerIds.length > 0) {
      const { data, error: customersError } = await supabase
        .from("customers")
        .select("id, name, phone, address, notes")
        .in("id", customerIds);

      if (customersError) {
        setError(
          "Los pedidos cargaron, pero no se pudieron consultar los clientes: " +
          customersError.message
        );
      } else {
        customers = data || [];
      }
    }

    const enrichedFrames = queue
      .map(frame => {
        const order = (orders || []).find(item => item.id === frame.order_id);
        const customer = order
          ? customers.find(item => item.id === order.customer_id)
          : null;

        const effectiveStatus = normalizeStatus(order?.status || frame.status);

        return {
          ...frame,
          order_type: frame.order_type || order?.order_type || "Sneakers",
          status: effectiveStatus,
          orders: order
            ? {
                ...order,
                status: effectiveStatus,
                customers: customer || null
              }
            : null
        };
      })
      .sort((a, b) => {
        const aCanceled = a.status === "Cancelado" ? 1 : 0;
        const bCanceled = b.status === "Cancelado" ? 1 : 0;
        if (aCanceled !== bCanceled) return aCanceled - bCanceled;

        if (a.order_type !== b.order_type) {
          return a.order_type.localeCompare(b.order_type);
        }

        if ((a.turn_number || 0) !== (b.turn_number || 0)) {
          return (a.turn_number || 0) - (b.turn_number || 0);
        }

        return new Date(a.created_at) - new Date(b.created_at);
      });

    setFrames(enrichedFrames);

    setSelectedFrame(current => {
      if (!current) return current;
      return enrichedFrames.find(item => item.id === current.id) || null;
    });

    setLoading(false);
  }

  async function loadPermissions() {
    setIsAdmin(true);
  }

  useEffect(() => {
    loadFrames();
    loadPermissions();
  }, []);

  function requestStatusUpdate(frame, status) {
    setError("");
    setMessage("");

    if (status === frame.status) return;

    if (!STATUS_OPTIONS.includes(status)) {
      setError("El estado seleccionado no es válido.");
      return;
    }

    if (status === "Cancelado") {
      setConfirmDialog({
        type: "cancel",
        frame,
        title: "Anular turno",
        description: `¿Deseas anular el turno ${getTypeLabel(frame.order_type)} #${frame.turn_number}? Los demás turnos se reorganizarán automáticamente.`,
        confirmText: "Sí, anular turno"
      });
      return;
    }

    updateStatus(frame, status);
  }

  async function updateStatus(frame, status) {
    if (!STATUS_OPTIONS.includes(status)) {
      setError("El estado seleccionado no es válido.");
      return;
    }

    setSavingId(frame.id);
    setError("");
    setMessage("");

    try {
      if (!frame.order_id) {
        throw new Error("Este turno no tiene un pedido relacionado.");
      }

      if (status === "Entregado") {
        const { data: deliveryResult, error: deliveryError } =
          await supabase.rpc("deliver_and_archive_order", {
            p_order_id: frame.order_id
          });

        if (deliveryError) throw deliveryError;

        if (!deliveryResult?.success) {
          throw new Error(
            deliveryResult?.message || "No se pudo completar la entrega."
          );
        }

        setSelectedFrame(current =>
          current?.id === frame.id ? null : current
        );

        await loadFrames();

        setMessage(
          `Pedido #${deliveryResult.order_number} entregado. Los turnos se reorganizaron correctamente.`
        );
        return;
      }

      const { data: updatedOrder, error: orderError } = await supabase
        .from("orders")
        .update({
          status,
          updated_at: new Date().toISOString()
        })
        .eq("id", frame.order_id)
        .select("id")
        .maybeSingle();

      if (orderError) throw orderError;

      if (!updatedOrder) {
        throw new Error(
          "No se encontró el pedido o no tienes permiso para actualizarlo."
        );
      }

      await loadFrames();

      setMessage(
        status === "Cancelado"
          ? `Turno ${getTypeLabel(frame.order_type)} anulado. Los turnos activos fueron reordenados.`
          : `Turno ${getTypeLabel(frame.order_type)} #${frame.turn_number} actualizado a ${status}.`
      );
    } catch (err) {
      await loadFrames();
      setError("No se pudo completar el cambio de estado: " + err.message);
    } finally {
      setSavingId(null);
    }
  }

  async function openDetails(frame) {
    setSelectedFrame(frame);
    setDetailPhotos([]);
    setPhotoViewerIndex(null);
    setDetailLoading(true);
    setError("");
    setMessage("");

    const { data: photoRows, error: photoError } = await supabase
      .from("order_photos")
      .select("id, storage_path, description, created_at")
      .eq("order_id", frame.order_id);

    if (photoError) {
      setError("No se pudieron cargar las fotografías: " + photoError.message);
      setDetailLoading(false);
      return;
    }

    const photosWithUrls = await Promise.all(
      (photoRows || []).map(async photo => {
        const { data, error: urlError } = await supabase.storage
          .from("pedido-fotos")
          .createSignedUrl(photo.storage_path, 3600);

        return {
          ...photo,
          url: urlError ? null : data?.signedUrl || null
        };
      })
    );

    setDetailPhotos(photosWithUrls);
    setDetailLoading(false);
  }

  function closeDetails() {
    setSelectedFrame(null);
    setDetailPhotos([]);
    setPhotoViewerIndex(null);
  }

  function showPreviousPhoto() {
    setPhotoViewerIndex(current => {
      if (current === null || detailPhotos.length === 0) return current;
      return (current - 1 + detailPhotos.length) % detailPhotos.length;
    });
  }

  function showNextPhoto() {
    setPhotoViewerIndex(current => {
      if (current === null || detailPhotos.length === 0) return current;
      return (current + 1) % detailPhotos.length;
    });
  }

  function requestDeleteFrame(frame) {
    if (!isAdmin) {
      setError("Solo un administrador puede eliminar definitivamente.");
      setMessage("");
      return;
    }

    if (frame.status !== "Cancelado") {
      setError("Solo se pueden eliminar definitivamente los pedidos cancelados.");
      setMessage("");
      return;
    }

    const order = frame.orders;
    const customerName =
      order?.customers?.name || order?.customer_name || "este cliente";

    setError("");
    setMessage("");

    setConfirmDialog({
      type: "delete",
      frame,
      title: "Eliminar pedido cancelado",
      description: `Vas a eliminar definitivamente el pedido #${order?.order_number ?? "—"} de ${customerName}. El cliente permanecerá registrado. Esta acción no se puede deshacer.`,
      confirmText: "Eliminar definitivamente"
    });
  }

  async function deleteFrame(frame) {
    if (!isAdmin) {
      setError("Solo un administrador puede eliminar definitivamente.");
      return;
    }

    setDeletingId(frame.id);
    setError("");
    setMessage("");

    try {
      const { data: currentOrder, error: currentOrderError } = await supabase
        .from("orders")
        .select("id, status, order_number")
        .eq("id", frame.order_id)
        .maybeSingle();

      if (currentOrderError) throw currentOrderError;

      if (!currentOrder) {
        throw new Error("El pedido ya no existe.");
      }

      if (currentOrder.status !== "Cancelado") {
        throw new Error(
          "Solo se pueden eliminar definitivamente los pedidos cancelados."
        );
      }

      const { error: deleteError } = await supabase
        .from("orders")
        .delete()
        .eq("id", frame.order_id);

      if (deleteError) throw deleteError;

      if (selectedFrame?.id === frame.id) {
        closeDetails();
      }

      await loadFrames();

      setMessage(
        `Pedido #${currentOrder.order_number ?? "—"} eliminado definitivamente. Los turnos se reorganizaron.`
      );
    } catch (err) {
      setError("No se pudo eliminar: " + err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function confirmAction() {
    if (!confirmDialog) return;

    const action = confirmDialog;
    setConfirmDialog(null);

    if (action.type === "cancel") {
      await updateStatus(action.frame, "Cancelado");
    } else if (action.type === "delete") {
      await deleteFrame(action.frame);
    }
  }

  const categoryFrames = useMemo(() => {
    if (typeFilter === "Todos") return frames;
    return frames.filter(frame => frame.order_type === typeFilter);
  }, [frames, typeFilter]);

  const visibleFrames = useMemo(() => {
    if (statusFilter === "Todos") return categoryFrames;

    if (statusFilter === "Pendientes") {
      return categoryFrames.filter(frame =>
        ["Recibido", "Pendiente"].includes(frame.status)
      );
    }

    if (statusFilter === "En diseño") {
      return categoryFrames.filter(frame => frame.status === "En diseño");
    }

    if (statusFilter === "En producción") {
      return categoryFrames.filter(frame => frame.status === "En producción");
    }

    if (statusFilter === "Terminados") {
      return categoryFrames.filter(frame =>
        ["Terminado", "Entregado"].includes(frame.status)
      );
    }

    if (statusFilter === "Cancelados") {
      return categoryFrames.filter(frame => frame.status === "Cancelado");
    }

    return categoryFrames;
  }, [categoryFrames, statusFilter]);

  const counts = useMemo(() => ({
    total: categoryFrames.filter(frame => frame.status !== "Cancelado").length,
    pending: categoryFrames.filter(frame =>
      ["Recibido", "Pendiente"].includes(frame.status)
    ).length,
    design: categoryFrames.filter(frame => frame.status === "En diseño").length,
    process: categoryFrames.filter(frame => frame.status === "En producción").length,
    finished: categoryFrames.filter(frame =>
      ["Terminado", "Entregado"].includes(frame.status)
    ).length,
    canceled: categoryFrames.filter(frame => frame.status === "Cancelado").length
  }), [categoryFrames]);

  const currentViewerPhoto =
    photoViewerIndex !== null ? detailPhotos[photoViewerIndex] : null;

  const currentCategoryLabel =
    typeFilter === "Todos" ? "Todos los trabajos" : getTypeLabel(typeFilter);

  return (
    <section className="frames-page">
      <div className="frames-heading">
        <div>
          <h2>Turnos</h2>
          <p>Organiza y controla los turnos de Sneakers y Tufting.</p>
        </div>

        <button
          className="secondary-button"
          onClick={loadFrames}
          disabled={loading}
        >
          ↻ Actualizar
        </button>
      </div>

      {(error || message) && (
        <div
          role="status"
          aria-live="polite"
          style={{
            marginBottom: "18px",
            padding: "15px 17px",
            borderRadius: "13px",
            border: error
              ? "1px solid rgba(255,90,90,0.4)"
              : "1px solid rgba(60,210,150,0.35)",
            background: error
              ? "rgba(255,70,70,0.10)"
              : "rgba(40,190,130,0.10)",
            color: error ? "#ff9999" : "#76e0b1",
            lineHeight: 1.6,
            overflowWrap: "anywhere"
          }}
        >
          <strong style={{ display: "block", marginBottom: "4px" }}>
            {error ? "Atención" : "Operación completada"}
          </strong>

          {error || message}

          <button
            type="button"
            onClick={() => {
              setError("");
              setMessage("");
            }}
            style={{
              display: "block",
              marginTop: "8px",
              padding: "5px 0",
              border: 0,
              background: "transparent",
              color: "inherit",
              cursor: "pointer"
            }}
          >
            Cerrar aviso ✕
          </button>
        </div>
      )}

      <div className="frames-list-panel" style={{ marginBottom: "20px" }}>
        <div style={{ padding: "18px" }}>
          <h3 style={{ marginTop: 0, marginBottom: "14px" }}>
            Categorías de turnos
          </h3>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
              gap: "10px"
            }}
          >
            <button
              type="button"
              onClick={() => {
                setTypeFilter("Todos");
                setStatusFilter("Todos");
              }}
              aria-pressed={typeFilter === "Todos"}
              className="secondary-button"
              style={{
                minHeight: "48px",
                borderColor: typeFilter === "Todos" ? "#68aaff" : undefined,
                background:
                  typeFilter === "Todos" ? "rgba(70,140,255,0.17)" : undefined
              }}
            >
              Todos ({frames.filter(f => f.status !== "Cancelado").length})
            </button>

            {ORDER_TYPES.map(type => {
              const count = frames.filter(
                frame =>
                  frame.order_type === type.value &&
                  frame.status !== "Cancelado"
              ).length;

              const active = typeFilter === type.value;

              return (
                <button
                  key={type.value}
                  type="button"
                  className="secondary-button"
                  aria-pressed={active}
                  onClick={() => {
                    setTypeFilter(type.value);
                    setStatusFilter("Todos");
                  }}
                  style={{
                    minHeight: "48px",
                    borderColor: active ? "#68aaff" : undefined,
                    background: active ? "rgba(70,140,255,0.17)" : undefined
                  }}
                >
                  {type.label} ({count})
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="frames-stats">
        <article className="frames-stat">
          <span>Turnos activos</span>
          <strong>{counts.total}</strong>
        </article>

        <article className="frames-stat">
          <span>Pendientes</span>
          <strong>{counts.pending}</strong>
        </article>

        <article className="frames-stat">
          <span>En diseño</span>
          <strong>{counts.design}</strong>
        </article>

        <article className="frames-stat">
          <span>En producción</span>
          <strong>{counts.process}</strong>
        </article>

        <article className="frames-stat">
          <span>Terminados</span>
          <strong>{counts.finished}</strong>
        </article>

        <article className="frames-stat">
          <span>Cancelados</span>
          <strong>{counts.canceled}</strong>
        </article>
      </div>

      <div className="frames-list-panel">
        <div className="frames-toolbar">
          <div>
            <h3 style={{ marginBottom: "4px" }}>Cola de trabajo</h3>
            <small style={{ opacity: 0.7 }}>{currentCategoryLabel}</small>
          </div>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            aria-label="Filtrar turnos por estado"
          >
            <option value="Todos">Todos los estados</option>
            <option value="Pendientes">Pendientes</option>
            <option value="En diseño">En diseño</option>
            <option value="En producción">En producción</option>
            <option value="Terminados">Terminados</option>
            <option value="Cancelados">Cancelados</option>
          </select>
        </div>

        {loading ? (
          <p className="customers-empty">Cargando turnos...</p>
        ) : visibleFrames.length === 0 ? (
          <p className="customers-empty">
            No hay turnos en esta categoría y estado.
          </p>
        ) : (
          <div className="frames-list">
            {visibleFrames.map(frame => {
              const order = frame.orders;
              const customer = order?.customers;
              const isCanceled = frame.status === "Cancelado";

              return (
                <article className="frame-row" key={frame.id}>
                  <div className="frame-number">
                    <span>{getTypeLabel(frame.order_type).toUpperCase()}</span>
                    <strong>{isCanceled ? "ANULADO" : `#${frame.turn_number}`}</strong>
                  </div>

                  <div className="frame-info">
                    <div className="frame-title">
                      <strong>
                        {customer?.name ||
                          order?.customer_name ||
                          "Cliente no disponible"}
                      </strong>

                      <span>Pedido #{order?.order_number ?? "—"}</span>
                    </div>

                    <p>{order?.description || "Sin descripción disponible"}</p>

                    <div className="frame-details">
                      <span>
                        Medidas: {order?.width ?? "—"} × {order?.height ?? "—"}
                      </span>

                      <span>Cantidad: {order?.quantity ?? "—"}</span>

                      {customer?.phone && <span>{customer.phone}</span>}
                    </div>

                    <small>Recibido: {formatDate(frame.created_at)}</small>
                  </div>

                  <div className="frame-actions">
                    <span
                      className={`frame-status ${
                        frame.status === "Terminado" ||
                        frame.status === "Entregado"
                          ? "is-done"
                          : frame.status === "En producción" ||
                            frame.status === "En diseño"
                          ? "is-progress"
                          : frame.status === "Cancelado"
                          ? "is-canceled"
                          : ""
                      }`}
                    >
                      {frame.status}
                    </span>

                    <label>Actualizar estado</label>

                    <select
                      value={frame.status}
                      disabled={savingId === frame.id || deletingId === frame.id}
                      onChange={e => requestStatusUpdate(frame, e.target.value)}
                    >
                      {STATUS_OPTIONS.map(status => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => openDetails(frame)}
                    >
                      Ver pedido
                    </button>

                    {frame.status !== "Cancelado" && (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={savingId === frame.id || deletingId === frame.id}
                        onClick={() => requestStatusUpdate(frame, "Cancelado")}
                      >
                        Anular turno
                      </button>
                    )}

                    {isAdmin && frame.status === "Cancelado" && (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={deletingId === frame.id || savingId === frame.id}
                        onClick={() => requestDeleteFrame(frame)}
                      >
                        {deletingId === frame.id
                          ? "Eliminando..."
                          : "Eliminar definitivamente"}
                      </button>
                    )}

                    {savingId === frame.id && <small>Guardando...</small>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {selectedFrame && (
        <div
          role="presentation"
          onClick={e => {
            if (e.target === e.currentTarget) closeDetails();
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0,0,0,0.78)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "16px",
            overflowY: "auto"
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="frame-detail-title"
            style={{
              width: "100%",
              maxWidth: "680px",
              maxHeight: "90vh",
              overflowY: "auto",
              background: "#101827",
              color: "#fff",
              border: "1px solid rgba(255,255,255,0.14)",
              borderRadius: "18px",
              padding: "22px",
              boxShadow: "0 20px 70px rgba(0,0,0,0.5)"
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                marginBottom: "18px"
              }}
            >
              <div>
                <h3 id="frame-detail-title" style={{ margin: 0 }}>
                  Detalles del pedido
                </h3>

                <small style={{ color: "#aab6c8" }}>
                  {getTypeLabel(selectedFrame.order_type)}{" "}
                  {selectedFrame.status === "Cancelado"
                    ? "(Anulado)"
                    : `#${selectedFrame.turn_number}`}
                </small>
              </div>

              <button
                type="button"
                className="secondary-button"
                onClick={closeDetails}
              >
                Cerrar ✕
              </button>
            </div>

            <div style={{ display: "grid", gap: "12px" }}>
              <div>
                <small style={{ color: "#aab6c8" }}>Cliente</small>
                <p style={{ margin: "4px 0" }}>
                  <strong>
                    {selectedFrame.orders?.customers?.name ||
                      selectedFrame.orders?.customer_name ||
                      "No disponible"}
                  </strong>
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Teléfono</small>
                <p style={{ margin: "4px 0" }}>
                  {selectedFrame.orders?.customers?.phone || "No registrado"}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Dirección</small>
                <p style={{ margin: "4px 0" }}>
                  {selectedFrame.orders?.customers?.address || "No registrada"}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Pedido</small>
                <p style={{ margin: "4px 0" }}>
                  #{selectedFrame.orders?.order_number ?? "—"} ·{" "}
                  {selectedFrame.orders?.order_type || "Sneakers"}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Descripción</small>
                <p style={{ margin: "4px 0" }}>
                  {selectedFrame.orders?.description || "Sin descripción"}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Medidas y cantidad</small>
                <p style={{ margin: "4px 0" }}>
                  {selectedFrame.orders?.width ?? "—"} ×{" "}
                  {selectedFrame.orders?.height ?? "—"} · Cantidad:{" "}
                  {selectedFrame.orders?.quantity ?? "—"}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Precio total</small>
                <p style={{ margin: "4px 0" }}>
                  RD$ {formatMoney(selectedFrame.orders?.price)}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Adelanto</small>
                <p style={{ margin: "4px 0" }}>
                  RD$ {formatMoney(selectedFrame.orders?.deposit)}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Balance pendiente</small>
                <p style={{ margin: "4px 0" }}>
                  RD${" "}
                  {formatMoney(
                    Math.max(
                      0,
                      Number(selectedFrame.orders?.price || 0) -
                        Number(selectedFrame.orders?.deposit || 0)
                    )
                  )}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>Entrega</small>
                <p style={{ margin: "4px 0" }}>
                  {selectedFrame.orders?.delivery_method || "Retiro en local"} ·{" "}
                  {formatDate(selectedFrame.orders?.delivery_date)}
                </p>
              </div>

              <div>
                <small style={{ color: "#aab6c8" }}>
                  Fotografías de referencia
                </small>

                {detailLoading ? (
                  <p style={{ margin: "8px 0" }}>Cargando fotografías...</p>
                ) : detailPhotos.length === 0 ? (
                  <p style={{ margin: "8px 0", color: "#aab6c8" }}>
                    Este pedido no tiene fotografías adjuntas.
                  </p>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fill, minmax(120px, 1fr))",
                      gap: "10px",
                      marginTop: "8px"
                    }}
                  >
                    {detailPhotos.map((photo, index) =>
                      photo.url ? (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={() => setPhotoViewerIndex(index)}
                          style={{
                            padding: 0,
                            border: "1px solid rgba(255,255,255,0.15)",
                            borderRadius: "10px",
                            overflow: "hidden",
                            background: "#090d16",
                            cursor: "pointer"
                          }}
                        >
                          <img
                            src={photo.url}
                            alt={photo.description || "Referencia"}
                            style={{
                              width: "100%",
                              height: "110px",
                              objectFit: "cover",
                              display: "block"
                            }}
                          />
                        </button>
                      ) : null
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {currentViewerPhoto && (
        <div
          role="presentation"
          onClick={e => {
            if (e.target === e.currentTarget) setPhotoViewerIndex(null);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1100,
            background: "rgba(0,0,0,0.9)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            padding: "20px"
          }}
        >
          <img
            src={currentViewerPhoto.url}
            alt={currentViewerPhoto.description || "Vista previa"}
            style={{
              maxWidth: "92vw",
              maxHeight: "78vh",
              borderRadius: "12px",
              objectFit: "contain"
            }}
          />

          <div style={{ display: "flex", gap: "12px", marginTop: "14px" }}>
            {detailPhotos.length > 1 && (
              <>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={showPreviousPhoto}
                >
                  ← Anterior
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={showNextPhoto}
                >
                  Siguiente →
                </button>
              </>
            )}

            <button
              type="button"
              className="secondary-button"
              onClick={() => setPhotoViewerIndex(null)}
            >
              Cerrar visor ✕
            </button>
          </div>
        </div>
      )}

      {confirmDialog && (
        <div
          role="presentation"
          onClick={e => {
            if (e.target === e.currentTarget) setConfirmDialog(null);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1200,
            background: "rgba(0,0,0,0.8)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "16px"
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            style={{
              width: "100%",
              maxWidth: "440px",
              background: "#111827",
              color: "#fff",
              border: "1px solid rgba(255,255,255,0.14)",
              borderRadius: "16px",
              padding: "22px"
            }}
          >
            <h3 style={{ marginTop: 0 }}>{confirmDialog.title}</h3>
            <p style={{ color: "#cbd5e1", lineHeight: 1.6 }}>
              {confirmDialog.description}
            </p>

            <div style={{ display: "flex", gap: "10px", marginTop: "20px" }}>
              <button
                type="button"
                className="secondary-button"
                style={{ flex: 1 }}
                onClick={() => setConfirmDialog(null)}
              >
                Cancelar
              </button>

              <button
                type="button"
                className="primary-button"
                style={{ flex: 1 }}
                onClick={confirmAction}
              >
                {confirmDialog.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
