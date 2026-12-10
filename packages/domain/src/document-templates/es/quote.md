<!-- BEGIN PRINTED DOCUMENT -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Cotización de reemplazo de techo

- Preparado para: {{customer_names}}
- Propiedad: {{property_address}}
- Número de trabajo: {{job_number}}
- Número de cotización: {{quote_number}}
- Versión de la cotización: {{quote_version_number}}, aprobada el {{approved_on}}
- Precio válido hasta: {{price_valid_until}}

## Qué es esta cotización {{pending_counsel}}

Esta cotización le dice, por escrito, el trabajo que proponemos y su precio. No es un contrato. El trabajo comienza solamente después de que usted y nosotros firmemos un contrato de techado y haya terminado el plazo para cancelar que comienza con la firma.

## El techo {{pending_counsel}}

Un "cuadro" son 100 pies cuadrados de superficie del techo. La "pendiente" es cuántas pulgadas sube el techo por cada 12 pulgadas de recorrido horizontal.

{{#each sections}}
- {{section_name}}: {{system}}, {{squares}}, {{pitch}}
{{/each}}

- Producto de tejas: {{product}}
- Color: {{colour}}
{{#each material_lines}}
- {{line_name}}: {{line_detail}}
{{/each}}

## Precio {{pending_counsel}}

- Reemplazo del techo: {{roof_price}}
{{#if extras_none}}
- Extras: Ninguno.
{{else}}{{#if extras_set}}
{{#each extras}}
- {{extra_name}}: {{extra_amount}}
{{/each}}
{{else}}
- Extras: sin definir
{{/if}}{{/if}}
- Impuesto especial (excise) del contratista: {{excise_line}} 
- **Total: {{total_price}}**

El total es el precio completo del trabajo. Cualquier impuesto especial (excise) del contratista está incluido en el total y nunca se suma aparte.

## Trabajo no incluido {{pending_counsel}}

Esta cotización no incluye:
{{#each work_not_included}}
- {{item}}: {{reason}}
{{/each}}

## Condiciones ocultas {{pending_counsel}}

Algunos problemas, como las tablas dañadas de la base del techo, no se pueden ver hasta que se quita el techo viejo.
{{#if hidden_condition_prices_set}}
Si los encontramos, reemplazamos la base del techo dañada a estos precios unitarios, hasta el límite indicado, y usted ve las fotos y la cantidad en su factura:
{{#each hidden_condition_prices}}
- {{item}}: {{unit_price}} por {{unit}}
{{/each}}
- Límite sin una orden de cambio: {{hidden_condition_limit}}
{{else}}
Precios unitarios de condiciones ocultas: sin definir. Si encontramos un problema oculto, le mostramos fotos, y cualquier trabajo que aumente el precio necesita primero su orden de cambio firmada.
{{/if}}

## Pagos, permiso y garantía {{pending_counsel}}

- Calendario de pagos: {{payment_schedule_summary}}
- Pague con cheque a nombre de {{company_display_name}}.
- Obtenemos el permiso de construcción de la Ciudad de Sioux Falls antes de comenzar. 
- Garantía de mano de obra: {{warranty_term}}. Usted puede pedirnos el texto completo de nuestra garantía de mano de obra antes de firmar cualquier cosa. 
- Los productos de techado tienen la garantía propia y aparte del fabricante.

## Deducibles del seguro {{pending_counsel}}

No pagamos, reembolsamos ni descontamos ninguna parte de un deducible del seguro. Si el seguro paga por cualquier parte de este trabajo, usted paga su propio deducible.

## Para seguir adelante {{pending_counsel}}

Si desea que hagamos este trabajo, firme abajo. Entonces prepararemos un contrato de techado a partir de esta cotización para que usted lo lea y lo firme. Firmar aquí no lo obliga a nada; usted queda obligado solamente cuando firma el contrato de techado.

Acepto la versión {{quote_version_number}} de la cotización y pido a {{company_display_name}} que prepare un contrato de techado a partir de ella.

Firma del cliente: ______________________________ Fecha: ____________________

---

{{company_display_name}} · Cotización {{quote_number}} · Versión {{quote_version_number}} · Huella digital {{document_fingerprint}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
