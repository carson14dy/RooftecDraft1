

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

{{letter_date}}

{{customer_names}}
{{customer_mailing_address}}

**Su cancelación del contrato {{agreement_number}}** {{pending_counsel}}

Estimado(a) {{customer_names}}:

Recibimos su cancelación de su contrato de techado {{agreement_number}}, con fecha {{agreement_date}}, para el trabajo en {{property_address}}. La recibimos el {{received_at}}, {{received_how}}.{{#if postmark_date}} El sobre tiene matasellos del {{postmark_date}}.{{/if}}

Su contrato está cancelado. No pediremos materiales para él ni haremos más trabajo conforme a él.

### Su dinero

Usted nos pagó conforme a este contrato:

{{payments_received}}

{{#if kept_back_lines}}
Su cancelación llegó después de los tres días hábiles indicados en su aviso de venta a domicilio, conforme a su derecho de cancelar por daños de tormenta. La ley de techado por daños de tormenta de Dakota del Sur nos permite retener lo siguiente. Se adjunta una copia de cada documento.

{{kept_back_lines}}

{{/if}}

Le devolvemos **{{refund_amount}}** por {{refund_method}}, a más tardar el **{{refund_target_date}}**.

{{#if no_instrument}}
Usted no firmó ningún pagaré, documento de préstamo ni otra promesa de pagarnos, y no tenemos ninguna garantía real sobre su propiedad, así que no hay nada más que devolver ni cancelar.
{{else}}
Le devolvemos {{instrument_description}} con esta carta, marcado como cancelado, y hemos terminado cualquier garantía real que surgió de este contrato.
{{/if}}

### Materiales en su casa

{{#if goods_pick_up}}
Los materiales que entregamos para este trabajo están en su casa. Los recogeremos, a nuestro costo, a más tardar el {{pickup_by_date}}. Por favor déjelos donde están y en las mismas condiciones. {{#if customer_phone}}Primero llamaremos al {{customer_phone}} para fijar una hora.{{else}}Primero nos pondremos en contacto con usted para fijar una hora.{{/if}}

{{/if}}
{{#if goods_leave}}
Los materiales que entregamos para este trabajo están en su casa. No los recogeremos. Usted puede quedarse con ellos o desecharlos, y no nos debe nada por ellos.

{{/if}}
{{#if goods_none}}
No entregamos ningún material en su casa para este trabajo.

{{/if}}

Si algo en esta carta es incorrecto, o si tiene una pregunta, por favor llame al {{company_phone}} o escriba a {{company_email}}.

Atentamente,

______________________
{{company_signer_name}}, {{company_signer_role}}
Por {{company_display_name}}

---

{{company_display_name}} · Carta de cancelación del contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.
