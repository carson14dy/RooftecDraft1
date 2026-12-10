<!-- BEGIN PRINTED DOCUMENT: PART 1, WORK ORDER -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Orden de trabajo

- Orden de trabajo: {{work_order_number}}, versión {{work_order_version}}
- Número de trabajo: {{job_number}}
- Propiedad: {{property_address}}
- Cliente: {{customer_names}}
- Cuadrilla: {{crew_name}}, jefe de cuadrilla {{crew_lead_name}}
- Hecha a partir de la versión {{contract_version_number}} del contrato{{#if replaces_version}}. Esta versión reemplaza la versión {{replaces_version}} de la orden de trabajo; lo que cambió está en la sección 7{{/if}}.

## 1. Fechas

- Entrega de materiales: {{delivery_date}} ({{delivery_status}})
- Fechas de la cuadrilla: {{crew_dates}} ({{schedule_status}})
- Aviso de inicio: {{start_notice}}

No empiece el trabajo, y no acepte una entrega de materiales, hasta que el aviso de inicio de arriba diga "released". El cliente tiene un derecho legal de cancelar, y el trabajo queda en espera hasta que ese plazo termine.

## 2. El techo

{{#each sections}}
- {{section_name}}: {{system}}, {{squares}}, {{pitch}}, capas por retirar: {{layers}}
{{/each}}

Materiales del pedido:
{{#each material_lines}}
- {{line_name}}: {{quantity}} {{unit}}{{#if colour}}, color {{colour}}{{/if}}
{{/each}}

No forma parte de este trabajo:
{{#each work_not_included}}
- {{item}}
{{/each}}

## 3. Instrucciones

1. Instale cada producto según las instrucciones escritas del fabricante. La garantía del fabricante depende de eso.
2. Siga el permiso de construcción y la inspección de la ciudad. Estado del permiso: {{permit_status}}.
3. Tome cada foto de la lista de fotos en la aplicación, en la etapa que ella pida.
4. Si encuentra un problema oculto, como un entablado del techo dañado, detenga esa parte, cúbrala contra el clima y repórtelo en la aplicación con fotos antes de hacer cualquier trabajo adicional. Límite preaprobado para este trabajo: {{hidden_condition_limit_words}}.
5. Proteja el paisajismo, las paredes y las ventanas durante la demolición del techo. Limpie cada día, y al final del trabajo barra el patio y la entrada de vehículos con un imán para recoger clavos.
6. Notas del sitio del cliente: {{site_notes}}
7. Instrucciones especiales: {{special_instructions}}

## 4. Con el cliente

Sea amable y mantenga el sitio ordenado. No reciba ningún pago del cliente. No hable del precio, del seguro ni de los deducibles. No acepte ningún cambio en el trabajo; envíe al cliente con {{company_display_name}} al {{company_phone}}.

## 5. Documentos de la cuadrilla en archivo

- Licencia de contratista de la ciudad: {{crew_city_licence_number}}, vence el {{crew_city_licence_expiry}}
- Certificado de seguro de responsabilidad civil: vence el {{crew_insurance_expiry}}
- Certificado de compensación laboral o exención: {{crew_workers_comp_status}}, vence el {{crew_workers_comp_expiry}}
- Certificado de exención del contratista principal para este proyecto: {{exemption_certificate_reference}}

## 6. Aceptación

Acepto la versión {{work_order_version}} de la orden de trabajo para {{crew_name}}, conforme a los términos del subcontrato firmados el {{subcontract_terms_signed_on}}.

Jefe de cuadrilla: {{crew_lead_name}} · Aceptada: {{accepted_at}} · o Rechazada: {{declined_at}}, motivo: {{decline_reason}}

{{#if replaces_version}}
## 7. Qué cambió desde la última versión

{{#each changes}}
- {{change_line}}
{{/each}}
{{/if}}

---

{{company_display_name}} · Trabajo {{job_number}} · Orden de trabajo {{work_order_number}} v{{work_order_version}} · Huella digital {{document_fingerprint}} · Página {{page}} de {{pages}}

<!-- END PRINTED DOCUMENT: PART 1 -->
