<!-- BEGIN PRINTED DOCUMENT. Regular type, 11 or 12 point. No statute sets a type size for an invoice. -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Factura: {{invoice_kind_heading}}

- Número de factura: {{invoice_number}}
- Fecha de esta factura: {{issued_on}}
- Contrato: {{agreement_number}}, versión {{contract_version_number}} del contrato
- Número de trabajo: {{job_number}}

**Facturar a:** {{customer_names}}, {{customer_mailing_address}}
**Trabajo en:** {{property_address}}

## Para qué es esta factura

Esta factura es por el {{installment_name}} que vence conforme a su contrato. Vence {{due_upon}}.

## Su cuenta

| | Monto |
|---|---|
| Precio original del contrato | {{original_contract_price}} |
{{#each change_orders}}| Orden de cambio {{number}}, {{date}} | {{amount_signed}} |
{{/each}}| **Precio del contrato ahora** | **{{contract_price_now}}** |
| Pagado hasta la fecha | {{paid_to_date}} |
{{#if credits_to_date}}| Créditos hasta la fecha | {{credits_to_date}} |
{{/if}}| **Monto a pagar ahora** | **{{amount_due_now}}** |
| Saldo después de pagar esta factura | {{balance_after_this}} |

El precio del contrato es el precio completo del trabajo. Cualquier impuesto especial (excise) del contratista está incluido en él y nunca se suma aparte.

{{#if excise_line_set}}
Impuesto especial (excise) del contratista de Dakota del Sur: {{excise_line}}, {{excise_treatment}}. Es parte de su total y nunca se cobra dos veces.
{{else}}
Impuesto especial (excise) del contratista: no definido.
{{/if}}

## Cómo pagar

Pague con cheque a nombre de {{company_display_name}}. Escriba el número de factura en su cheque. Envíelo por correo o entréguenoslo en {{seller_address}}.

Por favor no pague en efectivo. Un cheque le da a usted y a nosotros un registro claro.

Esta factura es una solicitud de pago. No es un recibo. Le damos un recibo por cada pago que recibimos.

{{#if lien_waiver_offered}}

Usted puede pedirnos una renuncia de gravamen (derecho de retención) por este pago. Una renuncia de gravamen es un documento firmado en el que renunciamos a nuestro derecho de reclamar un gravamen (derecho de retención) sobre su propiedad por el monto que usted pagó. Se la daremos cuando su pago haya sido acreditado. {{pending_counsel}}
{{/if}}

{{#if within_cancellation_window}}

Pagar esta factura no pone fin a su derecho de cancelar el contrato. Su aviso de cancelación explica ese derecho y cómo usarlo.
{{/if}}

## Preguntas

Si algo en esta factura le parece incorrecto, llámenos al {{company_phone}} o escriba a {{company_email}} antes de pagar. Corregimos un error con un documento nuevo. Nunca cambiamos una factura después de enviarla.

---

{{company_display_name}} · Factura {{invoice_number}} · Contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
