"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const initialForm = {
  customer_id: "",
  order_type: "Sneakers",
  description: "",
  width: "",
  height: "",
  quantity: "1",
  price: "",
  deposit: "0",
  delivery_method: "Retiro en local",
  delivery_date: "",
  status: "Recibido"
};

const initialCustomerForm = {
  name: "",
  phone: "",
  address: "",
  notes: ""
};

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
  "Sneakers",
  "Tufting"
];

function normalizeOrderType(type) {
  return ORDER_TYPES.includes(type) ? type : "Sneakers";
}

const statusSelectStyle = {
  width: "100%",
  minHeight: "46px",
  padding: "10px 12px",
  borderRadius: "10px",
  fontSize: "16px",
  boxSizing: "border-box",
  backgroundColor: "#0b1220",
  color: "#f8fafc",
  border: "1px solid #475569",
  colorScheme: "dark"
};

export default function OrdersModule({
  initialStatusFilter = "Todos"
}) {
  const supabase = createClient();

  const [customers, setCustomers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [customerForm, setCustomerForm] = useState(initialCustomerForm);

  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [photos, setPhotos] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState(null);

  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [editingOrder, setEditingOrder] = useState(null);
  const [existingPhotos, setExistingPhotos] = useState([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);

  const [viewingOrder, setViewingOrder] = useState(null);
  const [viewingPhotos, setViewingPhotos] = useState([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [lightboxPhotos, setLightboxPhotos] = useState([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const [pendingStatusChange, setPendingStatusChange] = useState(null);
  const hasLoadedRef = useRef(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);

  useEffect(() => {
    setStatusFilter(initialStatusFilter);
  }, [initialStatusFilter]);

  async function loadData() {
    // Solo la primera carga muestra "Cargando": las siguientes se actualizan en silencio
    if (!hasLoadedRef.current) setLoading(true);

    try {
      const [customerResult, orderResult] = await Promise.all([
        supabase
          .from("customers")
          .select("id,name,phone")
          .order("name"),

        supabase
          .from("orders")
          .select("*")
          .in("order_type", ORDER_TYPES)
          .neq("status", "Entregado")
          .order("created_at", { ascending: false })
      ]);

      if (customerResult.error) {
        setError("Error cargando clientes: " + customerResult.error.message);
      } else {
        setCustomers(customerResult.data || []);
      }

      if (orderResult.error) {
        setError("Error cargando pedidos: " + orderResult.error.message);
      } else {
        setOrders(orderResult.data || []);
      }
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const customerNames = useMemo(
    () => Object.fromEntries(customers.map(c => [c.id, c.name])),
    [customers]
  );

  const balance = Math.max(
    0,
    Number(form.price || 0) - Number(form.deposit || 0)
  );

  const filteredOrders = useMemo(() => {
    const term = search.trim().toLowerCase();

    return orders.filter(order => {
      const customerName =
        customerNames[order.customer_id] ||
        order.customer_name ||
        "";

      const orderType = normalizeOrderType(order.order_type);

      const matchesStatus =
        statusFilter === "Todos" ||
        (
          statusFilter === "Pendientes"
            ? ["Pendiente", "En diseño"].includes(order.status)
            : statusFilter === "En producción"
              ? order.status === "En producción"
              : order.status === statusFilter
        );

      if (!matchesStatus) return false;

      const matchesSearch =
        !term ||
        customerName.toLowerCase().includes(term) ||
        orderType.toLowerCase().includes(term) ||
        String(order.description || "").toLowerCase().includes(term) ||
        String(order.status || "").toLowerCase().includes(term);

      return matchesSearch;
    });
  }, [orders, customerNames, search, statusFilter]);

  function updateField(e) {
    const { name, value } = e.target;

    setForm(previous => ({
      ...previous,
      [name]: value
    }));
  }

  function updateCustomerField(e) {
    const { name, value } = e.target;

    setCustomerForm(previous => ({
      ...previous,
      [name]: value
    }));
  }

  function choosePhotos(e) {
    setPhotos(Array.from(e.target.files || []));
  }

  function validateForm() {
    if (!form.customer_id && !editingOrder?.customer_name) {
      return "Selecciona un cliente.";
    }

    if (!form.description.trim()) {
      return "Describe el trabajo solicitado.";
    }

    if (Number(form.price) < 0 || Number(form.deposit) < 0) {
      return "Los importes no pueden ser negativos.";
    }

    if (Number(form.deposit) > Number(form.price)) {
      return "El adelanto no puede superar el precio total.";
    }

    if (Number(form.quantity) < 1) {
      return "La cantidad debe ser al menos 1.";
    }

    if (Number(form.width) < 0 || Number(form.height) < 0) {
      return "Las medidas no pueden ser negativas.";
    }

    if (!STATUS_OPTIONS.includes(form.status)) {
      return "El estado seleccionado no es válido.";
    }

    return "";
  }

  async function recordOrderHistory(payload) {
    try {
      await supabase.from("order_history").insert(payload);
    } catch {
      // No bloquear la operación principal si el historial no permite inserción directa
    }
  }

  async function uploadOrderPhotos(orderId, userId, selectedPhotos) {
    if (!selectedPhotos.length) return 0;

    const photoRows = [];
    const folder = userId || "anon";

    for (const file of selectedPhotos) {
      if (!file.type.startsWith("image/")) {
        throw new Error(`${file.name} no es una imagen válida.`);
      }

      if (file.size > 12 * 1024 * 1024) {
        throw new Error(`${file.name} supera el límite de 12 MB.`);
      }

      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${folder}/${orderId}/${Date.now()}-${safeName}`;

      const { error: uploadError } = await supabase.storage
        .from("pedido-fotos")
        .upload(path, file, {
          contentType: file.type,
          upsert: false
        });

      if (uploadError) {
        throw new Error(
          `No se pudo subir ${file.name}: ${uploadError.message}`
        );
      }

      photoRows.push({
        order_id: orderId,
        storage_path: path,
        description: file.name,
        uploaded_by: userId || null
      });
    }

    if (photoRows.length) {
      const { error: photoError } = await supabase
        .from("order_photos")
        .insert(photoRows);

      if (photoError) {
        throw new Error(
          "Las imágenes se subieron, pero no se pudieron registrar: " +
          photoError.message
        );
      }
    }

    return photoRows.length;
  }

  async function loadOrderPhotos(orderId) {
    setLoadingPhotos(true);

    try {
      const { data, error } = await supabase
        .from("order_photos")
        .select("id,storage_path,description,created_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: true });

      if (error) throw error;

      const photosWithUrls = await Promise.all(
        (data || []).map(async photo => {
          const { data: signedData, error: signedError } =
            await supabase.storage
              .from("pedido-fotos")
              .createSignedUrl(photo.storage_path, 3600);

          return {
            ...photo,
            url: signedError ? null : signedData?.signedUrl
          };
        })
      );

      setExistingPhotos(photosWithUrls);
    } finally {
      setLoadingPhotos(false);
    }
  }

  async function saveOrderStatus(order, newStatus) {
    if (!STATUS_OPTIONS.includes(newStatus)) {
      throw new Error("El estado seleccionado no es válido.");
    }

    const oldStatus = order.status || "Recibido";
    const safeType = normalizeOrderType(order.order_type);

    if (oldStatus === newStatus) return null;

    if (newStatus === "Entregado") {
      const { data, error } = await supabase.rpc(
        "deliver_and_archive_order",
        { p_order_id: order.id }
      );

      if (error) {
        throw new Error("No se pudo entregar y archivar el pedido: " + error.message);
      }

      if (!data?.success) {
        throw new Error(data?.message || "No se pudo archivar el pedido.");
      }

      return data;
    }

    const { data: updatedOrder, error: updateError } = await supabase
      .from("orders")
      .update({
        status: newStatus,
        updated_at: new Date().toISOString()
      })
      .eq("id", order.id)
      .select("id,status")
      .maybeSingle();

    if (updateError) throw updateError;

    if (!updatedOrder) {
      throw new Error("No se encontró el pedido o no tienes permiso para modificarlo.");
    }

    recordOrderHistory({
      order_id: order.id,
      changed_by: null,
      action: "Estado modificado",
      details: {
        estado_anterior: oldStatus,
        estado_nuevo: newStatus,
        tipo_trabajo: safeType,
        origen: "Pedidos"
      }
    });

    return null;
  }

  async function requestStatusChange(order, newStatus) {
    setError("");
    setMessage("");

    if (!STATUS_OPTIONS.includes(newStatus)) {
      setError("El estado seleccionado no es válido.");
      return;
    }

    if (newStatus === order.status) return;

    if (newStatus === "Cancelado") {
      setPendingStatusChange({ order, newStatus });
      return;
    }

    await applyStatusChange(order, newStatus);
  }

  async function confirmStatusChange() {
    if (!pendingStatusChange) return;

    const { order, newStatus } = pendingStatusChange;
    setPendingStatusChange(null);

    await applyStatusChange(order, newStatus);
  }

  async function applyStatusChange(order, newStatus) {
    setError("");
    setMessage("");
    setUpdatingStatusId(order.id);

    const safeType = normalizeOrderType(order.order_type);

    try {
      // Actualiza la lista al instante; si falla, el bloque catch la restaura
      setOrders(previous =>
        newStatus === "Entregado"
          ? previous.filter(item => item.id !== order.id)
          : previous.map(item =>
              item.id === order.id ? { ...item, status: newStatus } : item
            )
      );

      await saveOrderStatus(order, newStatus);

      loadData();

      if (newStatus === "Entregado") {
        setViewingOrder(current =>
          current?.id === order.id ? null : current
        );

        setEditingOrder(current =>
          current?.id === order.id ? null : current
        );

        setMessage(
          `Pedido de ${safeType} entregado y archivado correctamente. Los turnos se reorganizaron.`
        );
      } else {
        setMessage(
          `El estado del pedido de ${safeType} cambió a "${newStatus}".`
        );
      }
    } catch (err) {
      setError(
        `No se pudo cambiar el estado del pedido de ${safeType}: ` +
        (err.message || "Error desconocido.")
      );
      await loadData();
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function handleCreateCustomer(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    if (!customerForm.name.trim()) {
      setError("Escribe el nombre del cliente.");
      return;
    }

    setSavingCustomer(true);

    try {
      const customerData = {
        name: customerForm.name.trim(),
        phone: customerForm.phone.trim() || null,
        address: customerForm.address.trim() || null,
        notes: customerForm.notes.trim() || null,
        created_by: null
      };

      const { data: newCustomer, error: customerError } = await supabase
        .from("customers")
        .insert(customerData)
        .select("id,name,phone")
        .single();

      if (customerError) throw customerError;

      setCustomers(previous => {
        const updated = [...previous, newCustomer];
        return updated.sort((a, b) => a.name.localeCompare(b.name));
      });

      setForm(previous => ({
        ...previous,
        customer_id: newCustomer.id
      }));

      setCustomerForm(initialCustomerForm);
      setShowCustomerForm(false);

      setMessage(
        `Cliente "${newCustomer.name}" registrado y seleccionado para el pedido.`
      );
    } catch (err) {
      setError(err.message || "No se pudo registrar el cliente.");
    } finally {
      setSavingCustomer(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    const validationError = validateForm();

    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);

    try {
      const safeOrderType = normalizeOrderType(form.order_type);

      const orderData = {
        customer_id: form.customer_id || null,
        order_type: safeOrderType,
        description: form.description.trim(),
        width: form.width ? Number(form.width) : null,
        height: form.height ? Number(form.height) : null,
        quantity: Number(form.quantity),
        price: Number(form.price || 0),
        deposit: Number(form.deposit || 0),
        currency: "DOP",
        status: form.status,
        delivery_method: form.delivery_method,
        delivery_date: form.delivery_date || null,
        created_by: null
      };

      const { data: order, error: orderError } = await supabase
        .from("orders")
        .insert(orderData)
        .select()
        .single();

      if (orderError) throw orderError;

      if (photos.length) {
        await uploadOrderPhotos(order.id, null, photos);
      }

      setForm(initialForm);
      setPhotos([]);

      const fileInput = document.getElementById("order-reference-photos");
      if (fileInput) fileInput.value = "";

      setMessage(`Pedido de ${safeOrderType} guardado correctamente.`);

      await loadData();
    } catch (err) {
      setError(err.message || "Ocurrió un error al registrar el pedido.");
    } finally {
      setSaving(false);
    }
  }

  async function openEditOrder(order) {
    setError("");
    setMessage("");
    setPhotos([]);
    setExistingPhotos([]);
    setEditingOrder(order);

    setForm({
      customer_id: order.customer_id || "",
      order_type: normalizeOrderType(order.order_type),
      description: order.description || "",
      width: order.width ?? "",
      height: order.height ?? "",
      quantity: String(order.quantity || 1),
      price: String(order.price ?? 0),
      deposit: String(order.deposit ?? 0),
      delivery_method: order.delivery_method || "Retiro en local",
      delivery_date: order.delivery_date || "",
      status: order.status || "Recibido"
    });

    try {
      await loadOrderPhotos(order.id);
    } catch (err) {
      setError("No se pudieron cargar las fotografías: " + err.message);
    }
  }

  function closeEditOrder() {
    if (saving) return;

    setEditingOrder(null);
    setExistingPhotos([]);
    setPhotos([]);
    setError("");
  }

  async function handleUpdateOrder(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    const validationError = validateForm();

    if (validationError) {
      setError(validationError);
      return;
    }

    if (!editingOrder) return;

    setSaving(true);

    try {
      const safeOrderType = normalizeOrderType(form.order_type);
      const isBeingDelivered = form.status === "Entregado";

      const persistedStatus = isBeingDelivered
        ? (editingOrder.status || "Recibido")
        : form.status;

      const updatedData = {
        customer_id: form.customer_id || null,
        order_type: safeOrderType,
        description: form.description.trim(),
        width: form.width ? Number(form.width) : null,
        height: form.height ? Number(form.height) : null,
        quantity: Number(form.quantity),
        price: Number(form.price || 0),
        deposit: Number(form.deposit || 0),
        currency: "DOP",
        status: persistedStatus,
        delivery_method: form.delivery_method,
        delivery_date: form.delivery_date || null,
        updated_at: new Date().toISOString()
      };

      const oldData = {
        customer_id: editingOrder.customer_id,
        order_type: normalizeOrderType(editingOrder.order_type),
        description: editingOrder.description,
        width: editingOrder.width,
        height: editingOrder.height,
        quantity: editingOrder.quantity,
        price: editingOrder.price,
        deposit: editingOrder.deposit,
        status: editingOrder.status,
        delivery_method: editingOrder.delivery_method,
        delivery_date: editingOrder.delivery_date
      };

      const { data: updatedOrder, error: updateError } = await supabase
        .from("orders")
        .update(updatedData)
        .eq("id", editingOrder.id)
        .select("id")
        .maybeSingle();

      if (updateError) throw updateError;

      if (!updatedOrder) {
        throw new Error(
          "No se encontró el pedido o no tienes permiso para modificarlo."
        );
      }

      recordOrderHistory({
        order_id: editingOrder.id,
        changed_by: null,
        action: "Pedido modificado",
        details: {
          anterior: oldData,
          nuevo: updatedData
        }
      });

      let photoMessage = "";

      if (photos.length) {
        const uploadedCount = await uploadOrderPhotos(
          editingOrder.id,
          null,
          photos
        );

        photoMessage = ` Se agregaron ${uploadedCount} fotografía(s).`;
      }

      if (isBeingDelivered) {
        const { data: deliveryResult, error: deliveryError } =
          await supabase.rpc("deliver_and_archive_order", {
            p_order_id: editingOrder.id
          });

        if (deliveryError) {
          throw new Error(
            "Los cambios se guardaron, pero no se pudo completar la entrega: " +
            deliveryError.message
          );
        }

        if (!deliveryResult?.success) {
          throw new Error(
            deliveryResult?.message ||
            "Los cambios se guardaron, pero no se pudo archivar el pedido."
          );
        }
      }

      setEditingOrder(null);
      setExistingPhotos([]);
      setPhotos([]);

      const fileInput = document.getElementById("edit-order-photos");
      if (fileInput) fileInput.value = "";

      if (isBeingDelivered) {
        setMessage(
          `Pedido de ${safeOrderType} entregado y archivado correctamente.${photoMessage} Los turnos se reorganizaron.`
        );
      } else {
        setMessage(
          `Pedido de ${safeOrderType} actualizado correctamente.${photoMessage}`
        );
      }

      await loadData();
    } catch (err) {
      setError(err.message || "No se pudo actualizar el pedido.");
    } finally {
      setSaving(false);
    }
  }

  async function openOrderDetails(order) {
    setViewingOrder(order);
    setViewingPhotos([]);
    setLoadingDetails(true);

    const { data, error } = await supabase
      .from("order_photos")
      .select("id,storage_path,description,created_at")
      .eq("order_id", order.id)
      .order("created_at", { ascending: true });

    if (error) {
      setMessage("No se pudieron cargar las fotografías del pedido.");
      setLoadingDetails(false);
      return;
    }

    const result = await Promise.all(
      (data || []).map(async photo => {
        const { data: signedData } = await supabase.storage
          .from("pedido-fotos")
          .createSignedUrl(photo.storage_path, 3600);

        return {
          ...photo,
          url: signedData?.signedUrl || null
        };
      })
    );

    setViewingPhotos(result);
    setLoadingDetails(false);
  }

  function closeOrderDetails() {
    setViewingOrder(null);
    setViewingPhotos([]);
  }

  function openPhotoViewer(photoList, index) {
    const availablePhotos = photoList.filter(photo => photo.url);
    const selectedPhoto = photoList[index];

    const selectedIndex = availablePhotos.findIndex(
      photo => photo.id === selectedPhoto?.id
    );

    if (!availablePhotos.length) return;

    setLightboxPhotos(availablePhotos);
    setLightboxIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }

  function closePhotoViewer() {
    setLightboxPhotos([]);
    setLightboxIndex(0);
  }

  function formatMoney(value) {
    return Number(value || 0).toLocaleString("es-DO", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  const overlayStyle = {
    position: "fixed",
    inset: 0,
    zIndex: 10000,
    background: "rgba(0,0,0,0.78)",
    backdropFilter: "blur(8px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "14px"
  };

  const modalStyle = {
    width: "100%",
    maxWidth: "760px",
    maxHeight: "92vh",
    overflowY: "auto",
    background: "#111827",
    color: "#f8fafc",
    border: "1px solid rgba(148,163,184,0.25)",
    borderRadius: "18px",
    padding: "22px",
    boxShadow: "0 25px 80px rgba(0,0,0,0.55)"
  };

  const modalInputStyle = {
    width: "100%",
    minHeight: "44px",
    marginTop: "7px",
    marginBottom: "14px",
    padding: "11px 12px",
    borderRadius: "9px",
    border: "1px solid rgba(148,163,184,0.35)",
    background: "#0b1220",
    color: "#f8fafc",
    fontSize: "16px",
    boxSizing: "border-box",
    colorScheme: "dark"
  };

  const modalLabelStyle = {
    display: "block",
    fontSize: "13px",
    fontWeight: 600,
    color: "#cbd5e1"
  };

  const modalButtonStyle = {
    minHeight: "44px",
    border: "1px solid rgba(148,163,184,0.3)",
    borderRadius: "10px",
    padding: "10px 16px",
    cursor: "pointer",
    fontWeight: 700
  };

  const filterLabels = {
    Todos: "Todos los pedidos",
    Recibido: "Pedidos recibidos",
    "En producción": "En producción",
    Pendientes: "Pedidos pendientes",
    Entregado: "Pedidos entregados",
    Cancelado: "Pedidos cancelados"
  };

  return (
    <section className="orders-page">
      <div className="orders-heading">
        <div>
          <h2>Pedidos</h2>
          <p>
            Registra trabajos, controla pagos y adjunta fotografías de referencia.
          </p>
        </div>

        <div className="customers-total">
          <strong>{filteredOrders.length}</strong>
          <span>
            {statusFilter === "Todos"
              ? "Pedidos recientes"
              : filterLabels[statusFilter]}
          </span>
        </div>
      </div>

      <div className="orders-layout">
        <form className="orders-form-panel" onSubmit={handleSubmit}>
          <h3>Nuevo pedido</h3>

          <label>Cliente</label>

          <select
            name="customer_id"
            value={form.customer_id}
            onChange={updateField}
            required
          >
            <option value="">Seleccionar cliente...</option>

            {customers.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}{c.phone ? ` — ${c.phone}` : ""}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setError("");
              setMessage("");
              setShowCustomerForm(!showCustomerForm);
            }}
            style={{ marginTop: "10px", marginBottom: "14px" }}
          >
            {showCustomerForm
              ? "Cancelar creación de cliente"
              : "+ Crear cliente"}
          </button>

          {showCustomerForm && (
            <div className="orders-inline-customer">
              <h4>Registrar nuevo cliente</h4>
              <p>
                Completa los datos para agregarlo directamente al pedido.
              </p>

              <label>Nombre completo</label>
              <input
                type="text"
                name="name"
                value={customerForm.name}
                onChange={updateCustomerField}
                placeholder="Nombre del cliente"
                required
              />

              <label>Teléfono</label>
              <input
                type="tel"
                name="phone"
                value={customerForm.phone}
                onChange={updateCustomerField}
                placeholder="Número de teléfono"
              />

              <label>Dirección</label>
              <input
                type="text"
                name="address"
                value={customerForm.address}
                onChange={updateCustomerField}
                placeholder="Dirección del cliente"
              />

              <label>Notas</label>
              <textarea
                name="notes"
                value={customerForm.notes}
                onChange={updateCustomerField}
                placeholder="Información adicional..."
                rows="2"
              />

              <button
                type="button"
                className="primary-button"
                disabled={savingCustomer}
                onClick={handleCreateCustomer}
              >
                {savingCustomer
                  ? "Guardando cliente..."
                  : "Guardar y seleccionar cliente"}
              </button>
            </div>
          )}

          {customers.length === 0 && (
            <p className="orders-hint">
              Todavía no hay clientes. Puedes crear el primero aquí mismo.
            </p>
          )}

          <label>Tipo de trabajo</label>
          <select
            name="order_type"
            value={form.order_type}
            onChange={updateField}
          >
            {ORDER_TYPES.map(type => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>

          <label>Descripción del trabajo</label>
          <textarea
            name="description"
            value={form.description}
            onChange={updateField}
            placeholder="Describe lo que solicita el cliente..."
            rows="3"
            required
          />

          <div className="orders-fields-two">
            <div>
              <label>Ancho</label>
              <input
                type="number"
                min="0"
                step="0.01"
                name="width"
                value={form.width}
                onChange={updateField}
                placeholder="Ej. 40"
              />
            </div>

            <div>
              <label>Alto</label>
              <input
                type="number"
                min="0"
                step="0.01"
                name="height"
                value={form.height}
                onChange={updateField}
                placeholder="Ej. 60"
              />
            </div>
          </div>

          <div className="orders-fields-two">
            <div>
              <label>Cantidad</label>
              <input
                type="number"
                min="1"
                step="1"
                name="quantity"
                value={form.quantity}
                onChange={updateField}
                required
              />
            </div>

            <div>
              <label>Estado</label>
              <select
                name="status"
                value={form.status}
                onChange={updateField}
              >
                {STATUS_OPTIONS.filter(
                  status => status !== "Cancelado"
                ).map(status => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="orders-fields-two">
            <div>
              <label>Precio total (RD$)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                name="price"
                value={form.price}
                onChange={updateField}
                placeholder="0.00"
                required
              />
            </div>

            <div>
              <label>Adelanto (RD$)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                name="deposit"
                value={form.deposit}
                onChange={updateField}
              />
            </div>
          </div>

          <div className="orders-balance">
            <span>Balance pendiente</span>
            <strong>RD$ {formatMoney(balance)}</strong>
          </div>

          <label>Forma de entrega</label>
          <select
            name="delivery_method"
            value={form.delivery_method}
            onChange={updateField}
          >
            <option value="Retiro en local">Retiro en local</option>
            <option value="Entrega a domicilio">Entrega a domicilio</option>
          </select>

          <label>Fecha de entrega (opcional)</label>
          <input
            type="date"
            name="delivery_date"
            value={form.delivery_date}
            onChange={updateField}
          />

          <label>Fotografías de referencia</label>
          <input
            id="order-reference-photos"
            className="orders-file-input"
            type="file"
            accept="image/*"
            multiple
            onChange={choosePhotos}
          />

          <p className="orders-hint">
            Puedes adjuntar varias imágenes. Máximo 12 MB por imagen.
          </p>

          {photos.length > 0 && (
            <div className="orders-selected-photos">
              {photos.map((file, i) => (
                <span key={`${file.name}-${i}`}>
                  ▧ {file.name}
                </span>
              ))}
            </div>
          )}

          <button
            className="primary-button"
            disabled={saving || customers.length === 0}
          >
            {saving ? "Guardando pedido..." : "Registrar pedido"}
          </button>

          {error && (
            <p className="customers-feedback error">{error}</p>
          )}

          {message && (
            <p className="customers-feedback">{message}</p>
          )}
        </form>

        <div className="orders-list-panel">
          <h3>Pedidos recientes</h3>

          <select
            style={statusSelectStyle}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            aria-label="Filtrar pedidos por estado"
          >
            <option value="Todos" style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}>Todos</option>
            <option value="Recibido" style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}>Recibido</option>
            <option value="Pendientes" style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}>Pendientes</option>
            <option value="En producción" style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}>En producción</option>
            <option value="Terminado" style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}>Terminado</option>
            <option value="Cancelado" style={{ backgroundColor: "#0b1220", color: "#f8fafc" }}>Cancelado</option>
          </select>

          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar por cliente, tipo, descripción o estado..."
          />

          {loading ? (
            <p className="customers-empty">Cargando pedidos...</p>
          ) : filteredOrders.length === 0 ? (
            <p className="customers-empty">No hay pedidos que coincidan.</p>
          ) : (
            <div className="orders-list">
              {filteredOrders.map(order => {
                const customerName =
                  customerNames[order.customer_id] ||
                  order.customer_name ||
                  "Cliente no disponible";
                const orderType = normalizeOrderType(order.order_type);

                return (
                  <article className="order-row" key={order.id}>
                    <div className="order-main">
                      <strong>
                        {orderType} · {customerName}
                      </strong>
                      <small>{order.description}</small>
                    </div>

                    <div className="order-meta">
                      <span>RD$ {formatMoney(order.price)}</span>
                      <select
                        style={statusSelectStyle}
                        value={order.status}
                        disabled={updatingStatusId === order.id}
                        onChange={e => requestStatusChange(order, e.target.value)}
                      >
                        {STATUS_OPTIONS.map(status => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>

                      <div className="order-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => openOrderDetails(order)}
                        >
                          Ver
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => openEditOrder(order)}
                        >
                          Editar
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {pendingStatusChange && (
        <div style={overlayStyle}>
          <div style={{ ...modalStyle, maxWidth: "440px" }}>
            <h3 style={{ marginTop: 0 }}>Confirmar anulación</h3>
            <p style={{ color: "#cbd5e1", lineHeight: 1.6 }}>
              ¿Deseas marcar como Cancelado este pedido de {normalizeOrderType(pendingStatusChange.order.order_type)}?
            </p>
            <div style={{ display: "flex", gap: "10px", marginTop: "18px" }}>
              <button
                type="button"
                style={{ ...modalButtonStyle, flex: 1, background: "#1e293b", color: "#fff" }}
                onClick={() => setPendingStatusChange(null)}
              >
                No, volver
              </button>
              <button
                type="button"
                style={{ ...modalButtonStyle, flex: 1, background: "#dc2626", color: "#fff" }}
                onClick={confirmStatusChange}
              >
                Sí, cancelar pedido
              </button>
            </div>
          </div>
        </div>
      )}

      {editingOrder && (
        <div style={overlayStyle}>
          <div style={modalStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <h3 style={{ margin: 0 }}>Editar pedido de {normalizeOrderType(editingOrder.order_type)}</h3>
              <button
                type="button"
                style={{ ...modalButtonStyle, background: "#1e293b", color: "#fff" }}
                onClick={closeEditOrder}
              >
                Cerrar ✕
              </button>
            </div>

            <form onSubmit={handleUpdateOrder}>
              <label style={modalLabelStyle}>
                Tipo de trabajo
                <select
                  name="order_type"
                  value={form.order_type}
                  onChange={updateField}
                  style={modalInputStyle}
                >
                  {ORDER_TYPES.map(type => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </label>

              <label style={modalLabelStyle}>
                Descripción
                <textarea
                  name="description"
                  value={form.description}
                  onChange={updateField}
                  rows="3"
                  style={modalInputStyle}
                  required
                />
              </label>

              <div className="orders-fields-two">
                <label style={modalLabelStyle}>
                  Ancho
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    name="width"
                    value={form.width}
                    onChange={updateField}
                    style={modalInputStyle}
                  />
                </label>

                <label style={modalLabelStyle}>
                  Alto
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    name="height"
                    value={form.height}
                    onChange={updateField}
                    style={modalInputStyle}
                  />
                </label>
              </div>

              <div className="orders-fields-two">
                <label style={modalLabelStyle}>
                  Cantidad
                  <input
                    type="number"
                    min="1"
                    step="1"
                    name="quantity"
                    value={form.quantity}
                    onChange={updateField}
                    style={modalInputStyle}
                    required
                  />
                </label>

                <label style={modalLabelStyle}>
                  Estado
                  <select
                    name="status"
                    value={form.status}
                    onChange={updateField}
                    style={modalInputStyle}
                  >
                    {STATUS_OPTIONS.map(status => (
                      <option key={status} value={status}>{status}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="orders-fields-two">
                <label style={modalLabelStyle}>
                  Precio total (RD$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    name="price"
                    value={form.price}
                    onChange={updateField}
                    style={modalInputStyle}
                    required
                  />
                </label>

                <label style={modalLabelStyle}>
                  Adelanto (RD$)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    name="deposit"
                    value={form.deposit}
                    onChange={updateField}
                    style={modalInputStyle}
                  />
                </label>
              </div>

              <label style={modalLabelStyle}>
                Forma de entrega
                <select
                  name="delivery_method"
                  value={form.delivery_method}
                  onChange={updateField}
                  style={modalInputStyle}
                >
                  <option value="Retiro en local">Retiro en local</option>
                  <option value="Entrega a domicilio">Entrega a domicilio</option>
                </select>
              </label>

              <label style={modalLabelStyle}>
                Fecha de entrega
                <input
                  type="date"
                  name="delivery_date"
                  value={form.delivery_date}
                  onChange={updateField}
                  style={modalInputStyle}
                />
              </label>

              <label style={modalLabelStyle}>
                Agregar fotografías
                <input
                  id="edit-order-photos"
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={choosePhotos}
                  style={modalInputStyle}
                />
              </label>

              {loadingPhotos ? (
                <p style={{ color: "#94a3b8" }}>Cargando fotografías actuales...</p>
              ) : existingPhotos.length > 0 && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: "8px", marginBottom: "14px" }}>
                  {existingPhotos.map((photo, idx) =>
                    photo.url ? (
                      <button
                        key={photo.id}
                        type="button"
                        onClick={() => openPhotoViewer(existingPhotos, idx)}
                        style={{ padding: 0, border: "1px solid rgba(148,163,184,0.3)", borderRadius: "8px", overflow: "hidden", background: "#090d16", cursor: "pointer" }}
                      >
                        <img src={photo.url} alt={photo.description || "Foto"} style={{ width: "100%", height: "90px", objectFit: "cover", display: "block" }} />
                      </button>
                    ) : null
                  )}
                </div>
              )}

              <div style={{ display: "flex", gap: "10px", marginTop: "10px" }}>
                <button
                  type="button"
                  style={{ ...modalButtonStyle, flex: 1, background: "#1e293b", color: "#fff" }}
                  onClick={closeEditOrder}
                  disabled={saving}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  style={{ ...modalButtonStyle, flex: 1, background: "#2563eb", color: "#fff" }}
                  disabled={saving}
                >
                  {saving ? "Guardando..." : "Guardar cambios"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewingOrder && (
        <div style={overlayStyle}>
          <div style={modalStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <h3 style={{ margin: 0 }}>Detalle del pedido</h3>
              <button
                type="button"
                style={{ ...modalButtonStyle, background: "#1e293b", color: "#fff" }}
                onClick={closeOrderDetails}
              >
                Cerrar ✕
              </button>
            </div>

            <p><strong>Cliente:</strong> {customerNames[viewingOrder.customer_id] || viewingOrder.customer_name || "No disponible"}</p>
            <p><strong>Tipo:</strong> {normalizeOrderType(viewingOrder.order_type)}</p>
            <p><strong>Estado:</strong> {viewingOrder.status}</p>
            <p><strong>Descripción:</strong> {viewingOrder.description || "Sin descripción"}</p>
            <p><strong>Medidas:</strong> {viewingOrder.width ?? "—"} × {viewingOrder.height ?? "—"} · <strong>Cantidad:</strong> {viewingOrder.quantity ?? "—"}</p>
            <p><strong>Precio:</strong> RD$ {formatMoney(viewingOrder.price)} · <strong>Adelanto:</strong> RD$ {formatMoney(viewingOrder.deposit)}</p>
            <p><strong>Entrega:</strong> {viewingOrder.delivery_method || "Retiro en local"} · {viewingOrder.delivery_date || "Sin fecha"}</p>

            {loadingDetails ? (
              <p style={{ color: "#94a3b8" }}>Cargando fotografías...</p>
            ) : viewingPhotos.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: "10px", marginTop: "12px" }}>
                {viewingPhotos.map((photo, idx) =>
                  photo.url ? (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => openPhotoViewer(viewingPhotos, idx)}
                      style={{ padding: 0, border: "1px solid rgba(148,163,184,0.3)", borderRadius: "8px", overflow: "hidden", background: "#090d16", cursor: "pointer" }}
                    >
                      <img src={photo.url} alt={photo.description || "Foto"} style={{ width: "100%", height: "100px", objectFit: "cover", display: "block" }} />
                    </button>
                  ) : null
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {lightboxPhotos.length > 0 && (
        <div style={overlayStyle}>
          <div style={{ ...modalStyle, maxWidth: "820px", textAlign: "center" }}>
            <img
              src={lightboxPhotos[lightboxIndex]?.url}
              alt={lightboxPhotos[lightboxIndex]?.description || "Vista previa"}
              style={{ maxWidth: "100%", maxHeight: "72vh", objectFit: "contain", borderRadius: "10px" }}
            />
            <div style={{ display: "flex", justifyContent: "center", gap: "10px", marginTop: "14px" }}>
              {lightboxPhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    style={{ ...modalButtonStyle, background: "#1e293b", color: "#fff" }}
                    onClick={() => setLightboxIndex(i => (i - 1 + lightboxPhotos.length) % lightboxPhotos.length)}
                  >
                    ← Anterior
                  </button>
                  <button
                    type="button"
                    style={{ ...modalButtonStyle, background: "#1e293b", color: "#fff" }}
                    onClick={() => setLightboxIndex(i => (i + 1) % lightboxPhotos.length)}
                  >
                    Siguiente →
                  </button>
                </>
              )}
              <button
                type="button"
                style={{ ...modalButtonStyle, background: "#dc2626", color: "#fff" }}
                onClick={closePhotoViewer}
              >
                Cerrar visor ✕
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
