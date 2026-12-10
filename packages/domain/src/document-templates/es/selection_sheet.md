<!-- BEGIN PRINTED DOCUMENT -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Hoja de selección de materiales y color

- Cliente: {{customer_names}}
- Propiedad: {{property_address}}
- Número de trabajo: {{job_number}}
- Número de contrato: {{agreement_number}}
- Fecha de la hoja: {{selection_date}}

## 1. Lo que usted eligió

- Producto de tejas: {{product}}
- Color: {{colour}}
{{#each accessory_lines}}
- {{line_name}}: {{line_detail}}
{{/each}}
- Área del techo: {{squares_total}} (un cuadro son 100 pies cuadrados de superficie del techo)

{{#if items_to_choose}}
Aún falta elegir: {{items_to_choose}}. Usted los elige, y nosotros anotamos su elección en una hoja nueva antes de hacer el pedido.
{{/if}}

## 2. Por favor revise antes de firmar

Pedimos exactamente lo que está en esta hoja. Por favor revise con cuidado el producto y el nombre del color. Los colores en una pantalla o en una página impresa pueden verse diferentes de un techo real, por eso le sugerimos que vea una muestra física antes de firmar.

Si usted cambia de opinión después de que hagamos el pedido, avísenos de inmediato. Un cambio que modifique el precio necesita una orden de cambio firmada.

## 3. Firma

Elegí los productos y el color indicados arriba.

Firma o iniciales del cliente: ______________________________ Fecha: ____________________

Registrado por: {{recorded_by_name}}, {{recorded_by_role}}, el {{recorded_at}}

---

{{company_display_name}} · Trabajo {{job_number}} · Hoja de selección · Huella digital {{document_fingerprint}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
