<!-- BEGIN PRINTED DOCUMENT. Regular type, 11 or 12 point. -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Recibo de pago

- Número de recibo: {{receipt_number}}
- Fecha de recepción: {{received_on}}
- Recibido de: {{payer_name}}
- Cliente: {{customer_names}}
- Trabajo en: {{property_address}}
- Contrato: {{agreement_number}} · Número de trabajo: {{job_number}}

## El pago

| | |
|---|---|
| **Monto recibido** | **{{amount_received}}** |
{{#if tender}}| Pagado con | {{tender}} |
{{/if}}| Aplicado a | {{applied_to}} (factura {{invoice_number}}) |

## Su cuenta después de este pago

| | Monto |
|---|---|
| Precio del contrato ahora | {{contract_price_now}} |
| Pagado hasta la fecha, incluido este pago | {{paid_to_date}} |
{{#if credits_to_date}}| Créditos hasta la fecha | {{credits_to_date}} |
{{/if}}| **Saldo restante** | **{{balance_remaining}}** |
{{#if overpaid_amount}}| Pagado en exceso del precio del contrato | {{overpaid_amount}} |
{{/if}}

{{#if overpaid_amount}}

Usted pagó {{overpaid_amount}} más que el precio del contrato. Se lo devolveremos y le enviaremos una constancia de reembolso.
{{/if}}

{{#if paid_in_full}}

Su contrato está pagado en su totalidad.
{{/if}}

Gracias. Recibimos este pago y ya fue acreditado. Por favor guarde este recibo con su contrato.

{{#if lien_waiver_number}}

Nuestra renuncia de gravamen (derecho de retención) por este pago es el número {{lien_waiver_number}}. Está adjunta. {{pending_counsel}}
{{else}}

Usted puede pedirnos una renuncia de gravamen (derecho de retención) por este pago. Llame al {{company_phone}} o escriba a {{company_email}}. {{pending_counsel}}
{{/if}}

---

{{company_display_name}} · Recibo {{receipt_number}} · Contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
