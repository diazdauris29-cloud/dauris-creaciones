"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function CustomersModule() {
  const supabase = createClient();

  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [deleteDialog, setDeleteDialog] = useState(null);

  const [form, setForm] = useState({
    name: "",
    phone: "",
    address: "",
    notes: ""
  });

  async function loadPermissions() {
    setIsAdmin(true);
  }

  async function loadCustomers() {
    setLoading(true);

    const { data, error } = await supabase
      .from("customers")
      .select("id,name,phone,address,notes,created_at")
      .order("created_at", { ascending: false });

    if (error) {
      setError("No se pudieron cargar los clientes: " + error.message);
    } else {
      setCustomers(data || []);
    }

    setLoading(false);
  }

  useEffect(() => {
    loadCustomers();
    loadPermissions();
  }, []);

  const filtered = useMemo(() => {
    const term = search.toLowerCase().trim();

    return customers.filter(c =>
      [c.name, c.phone, c.address].some(v =>
        (v || "").toLowerCase().includes(term)
      )
    );
  }, [customers, search]);

  const allVisibleSelected =
    filtered.length > 0 &&
    filtered.every(c => selectedIds.includes(c.id));

  function updateField(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  function toggleCustomer(id) {
    setSelectedIds(previous =>
      previous.includes(id)
        ? previous.filter(item => item !== id)
        : [...previous, id]
    );
  }

  function toggleAllVisible() {
    if (allVisibleSelected) {
      setSelectedIds(previous =>
        previous.filter(id => !filtered.some(c => c.id === id))
      );
    } else {
      setSelectedIds(previous => [
        ...new Set([...previous, ...filtered.map(c => c.id)])
      ]);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    if (!form.name.trim()) {
      setError("Escribe el nombre del cliente.");
      return;
    }

    setSaving(true);

    const { error } = await supabase.from("customers").insert({
      name: form.name.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      notes: form.notes.trim()
    });

    if (error) {
      setError("No se pudo registrar el cliente: " + error.message);
    } else {
      setForm({
        name: "",
        phone: "",
        address: "",
        notes: ""
      });

      setMessage("Cliente registrado correctamente.");
      await loadCustomers();
    }

    setSaving(false);
  }

  function requestDeleteCustomer(customer) {
    if (!isAdmin) {
      setError("Solo un administrador puede eliminar clientes.");
      setMessage("");
      return;
    }

    setError("");
    setMessage("");

    setDeleteDialog({
      type: "single",
      customers: [customer]
    });
  }

  function requestDeleteSelected() {
    if (!isAdmin) {
      setError("Solo un administrador puede eliminar clientes.");
      setMessage("");
      return;
    }

    const selectedCustomers = customers.filter(c =>
      selectedIds.includes(c.id)
    );

    if (selectedCustomers.length === 0) {
      setError("Selecciona al menos un cliente.");
      setMessage("");
      return;
    }

    setError("");
    setMessage("");

    setDeleteDialog({
      type: "multiple",
      customers: selectedCustomers
    });
  }

  async function confirmDelete() {
    if (!deleteDialog || deleting) return;

    setDeleting(true);
    setError("");
    setMessage("");

    const deletedIds = [];
    const blockedCustomers = [];
    const unexpectedErrors = [];

    for (const customer of deleteDialog.customers) {
      const { error } = await supabase.rpc(
        "delete_customer_if_delivered",
        { p_customer_id: customer.id }
      );

      if (!error) {
        deletedIds.push(customer.id);
      } else if (
        error.message?.toLowerCase().includes("trabajos pendientes de entrega")
      ) {
        blockedCustomers.push(customer.name);
      } else {
        unexpectedErrors.push(
          `${customer.name}: ${error.message}`
        );
      }
    }

    if (deletedIds.length > 0) {
      setCustomers(previous =>
        previous.filter(c => !deletedIds.includes(c.id))
      );

      setSelectedIds(previous =>
        previous.filter(id => !deletedIds.includes(id))
      );
    }

    const results = [];

    if (deletedIds.length > 0) {
      results.push(
        `${deletedIds.length} cliente(s) eliminado(s). Sus pedidos y registros históricos se conservaron.`
      );
    }

    if (blockedCustomers.length > 0) {
      results.push(
        `No se pudieron eliminar ${blockedCustomers.length} cliente(s): ${blockedCustomers.join(", ")}. Tienen trabajos pendientes de entrega.`
      );
    }

    if (unexpectedErrors.length > 0) {
      results.push(
        "Error del sistema: " + unexpectedErrors.join(" | ")
      );
    }

    if (deletedIds.length === 0 && blockedCustomers.length === 0) {
      setError(results.join(" ") || "No se pudo completar la eliminación.");
    } else if (blockedCustomers.length > 0 || unexpectedErrors.length > 0) {
      setError(results.join(" "));
    } else {
      setMessage(results.join(" "));
    }

    setDeleteDialog(null);
    setDeleting(false);
  }

  function closeDeleteDialog() {
    if (deleting) return;
    setDeleteDialog(null);
  }

  return (
    <section className="customers-page">
      <div className="customers-heading">
        <div>
          <h2>Clientes</h2>
          <p>Administra los clientes de Dauris Creaciones.</p>
        </div>

        <div className="customers-total">
          <strong>{customers.length}</strong>
          <span>Clientes registrados</span>
        </div>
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
            {error ? "No se pudo completar la operación" : "Operación completada"}
          </strong>
          {error || message}
        </div>
      )}

      <div className="customers-layout">
        <form
          className="customers-form-panel customers-form"
          onSubmit={handleSubmit}
        >
          <h3>Registrar cliente</h3>

          <label>Nombre completo</label>
          <input
            name="name"
            value={form.name}
            onChange={updateField}
            placeholder="Nombre del cliente"
            required
          />

          <label>Teléfono</label>
          <input
            name="phone"
            value={form.phone}
            onChange={updateField}
            placeholder="Número de teléfono"
          />

          <label>Dirección</label>
          <input
            name="address"
            value={form.address}
            onChange={updateField}
            placeholder="Dirección del cliente"
          />

          <label>Notas</label>
          <textarea
            name="notes"
            value={form.notes}
            onChange={updateField}
            placeholder="Información adicional"
            rows="3"
          />

          <button className="primary-button" disabled={saving}>
            {saving ? "Guardando..." : "Guardar cliente"}
          </button>
        </form>

        <div className="customers-list-panel">
          <div className="customers-list-header">
            <h3>Directorio de clientes</h3>

            <input
              className="customers-search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar cliente..."
            />
          </div>

          {isAdmin && !loading && customers.length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                margin: "12px 0",
                padding: "12px",
                borderRadius: "12px",
                background: "rgba(255,255,255,0.04)"
              }}
            >
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "9px",
                  cursor: "pointer"
                }}
              >
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                />
                <span>
                  Seleccionar todos ({filtered.length})
                </span>
              </label>

              <button
                type="button"
                onClick={requestDeleteSelected}
                disabled={deleting || selectedIds.length === 0}
                style={{
                  padding: "10px 14px",
                  borderRadius: "10px",
                  border: "1px solid rgba(255,90,90,0.35)",
                  background: "rgba(255,70,70,0.12)",
                  color: "#ff8b8b",
                  cursor: deleting ? "wait" : "pointer",
                  opacity: selectedIds.length === 0 ? 0.5 : 1
                }}
              >
                {deleting
                  ? "Procesando..."
                  : `Eliminar seleccionados (${selectedIds.length})`}
              </button>
            </div>
          )}

          {loading ? (
            <p className="customers-empty">Cargando clientes...</p>
          ) : filtered.length === 0 ? (
            <p className="customers-empty">
              Todavía no hay clientes registrados.
            </p>
          ) : (
            <div className="customers-list">
              {filtered.map(c => (
                <div className="customer-row" key={c.id}>
                  {isAdmin && (
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(c.id)}
                      onChange={() => toggleCustomer(c.id)}
                      aria-label={`Seleccionar ${c.name}`}
                    />
                  )}

                  <div className="customer-avatar">
                    {(c.name || "?").charAt(0).toUpperCase()}
                  </div>

                  <div className="customer-details">
                    <strong>{c.name}</strong>
                    <span>{c.phone || "Sin teléfono"}</span>
                    {c.address && <small>{c.address}</small>}
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => requestDeleteCustomer(c)}
                      disabled={deleting}
                      title={`Eliminar a ${c.name}`}
                      style={{
                        padding: "8px 11px",
                        borderRadius: "9px",
                        border: "1px solid rgba(255,90,90,0.3)",
                        background: "rgba(255,70,70,0.10)",
                        color: "#ff8b8b",
                        cursor: deleting ? "wait" : "pointer",
                        flexShrink: 0
                      }}
                    >
                      Eliminar
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {deleteDialog && (
        <div
          onClick={closeDeleteDialog}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
            background: "rgba(0,0,0,0.78)",
            backdropFilter: "blur(9px)"
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-customer-title"
            style={{
              width: "100%",
              maxWidth: "440px",
              padding: "25px",
              borderRadius: "19px",
              border: "1px solid rgba(255,255,255,0.12)",
              background: "#111827",
              boxShadow: "0 25px 80px rgba(0,0,0,0.55)",
              color: "#fff"
            }}
          >
            <div
              style={{
                width: "45px",
                height: "45px",
                display: "grid",
                placeItems: "center",
                borderRadius: "13px",
                marginBottom: "16px",
                background: "rgba(255,70,70,0.13)",
                color: "#ff8585",
                fontSize: "22px"
              }}
            >
              !
            </div>

            <h3
              id="delete-customer-title"
              style={{ margin: "0 0 12px", fontSize: "19px" }}
            >
              Confirmar eliminación
            </h3>

            <p style={{ color: "#c4cad5", lineHeight: 1.65 }}>
              {deleteDialog.type === "single"
                ? `¿Deseas eliminar a ${deleteDialog.customers[0].name}?`
                : `Vas a intentar eliminar ${deleteDialog.customers.length} cliente(s).`}
            </p>

            <p style={{ color: "#9ca8bb", fontSize: "13px", lineHeight: 1.6 }}>
              Solo se eliminarán los clientes cuyos pedidos estén entregados
              o cancelados. Los clientes con trabajos pendientes se conservarán.
              Sus pedidos y registros históricos no se borrarán.
            </p>

            <div
              style={{
                display: "flex",
                gap: "10px",
                marginTop: "23px"
              }}
            >
              <button
                type="button"
                onClick={closeDeleteDialog}
                disabled={deleting}
                style={{
                  flex: 1,
                  padding: "12px",
                  borderRadius: "10px",
                  border: "1px solid rgba(255,255,255,0.15)",
                  background: "rgba(255,255,255,0.06)",
                  color: "#e5e7eb",
                  cursor: "pointer"
                }}
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                style={{
                  flex: 1,
                  padding: "12px",
                  borderRadius: "10px",
                  border: "1px solid rgba(255,90,90,0.4)",
                  background: "rgba(220,55,55,0.22)",
                  color: "#ff9999",
                  fontWeight: 600,
                  cursor: deleting ? "wait" : "pointer"
                }}
              >
                {deleting ? "Procesando..." : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
