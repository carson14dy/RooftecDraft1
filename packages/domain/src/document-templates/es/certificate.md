<!-- BEGIN PRINTED DOCUMENT. Regular type, 11 or 12 point. -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Certificado de terminación

- Número de certificado: {{certificate_number}}, versión {{certificate_version}}
- Cliente: {{customer_names}}
- Propiedad: {{property_address}}
- Contrato: {{agreement_number}}, versión {{contract_version_number}} del contrato · Número de trabajo: {{job_number}}

## El trabajo {{pending_counsel}}

Hemos terminado el trabajo de techado conforme al contrato y la versión indicados arriba.

{{#each scope_summary}}
- {{section_name}}: {{squares}}, {{pitch}}
{{/each}}
- Producto y color: {{product}}, {{colour}}
- Cambios hechos por orden de cambio: {{#each change_orders}}{{number}} ({{description}}); {{/each}}

| | Fecha |
|---|---|
| Inicio del trabajo | {{work_started_on}} |
| Último día de trabajo en la propiedad | {{last_work_date}} |
| El techo estuvo terminado y listo para usarse | {{ready_for_use_on}} |

"Listo para usarse" significa la fecha en que el techo nuevo quedó lo bastante terminado para proteger la casa como debe hacerlo un techo, aunque todavía quedaran abiertos pequeños puntos de la lista de pendientes.

## Revisiones al terminar

- Inspección del permiso de construcción de la ciudad: {{permit_status}}
- Limpieza del patio, los canalones y la entrada de vehículos, incluido el barrido de clavos: {{clean_up_done}}
- Fotos del techo terminado guardadas en el archivo de su trabajo: {{photos_count}}
- {{manufacturer_registration}}

## Lista de pendientes

{{#if punch_items}}
| N.º | Dónde | Qué hay que hacer | Quién lo arregla | Estado | Hecho el |
|---|---|---|---|---|---|
{{#each punch_items}}| {{number}} | {{location}} | {{description}} | {{fixer}} | {{state}} | {{done_on}} |
{{/each}}

Terminaremos cada punto abierto de esta lista. Cuando todos estén hechos, le daremos una nueva versión de este certificado.
{{else}}
No hay puntos pendientes.
{{/if}}

## Qué significa este certificado {{pending_counsel}}

**Terminación no es pago.** Este certificado registra que el trabajo físico está hecho. Su factura final muestra cualquier saldo. Pagar ese saldo es un paso aparte.

Al firmar, usted declara que ha visto el trabajo terminado y la lista de pendientes de arriba. Firmar no renuncia a ningún derecho que usted tenga conforme al contrato, la garantía de mano de obra, la garantía del fabricante o la ley.

{{#if warranty_ready}}Su garantía de mano de obra empieza en la fecha de "listo para usarse" de arriba. Se la entregamos con este certificado.{{else}}Su garantía de mano de obra empieza en la fecha de "listo para usarse" de arriba. Se la entregaremos como un documento aparte.{{/if}} La garantía del fabricante sobre los productos del techo es un documento aparte del fabricante.

Si ve un problema más adelante, llámenos al {{company_phone}} o escriba a {{company_email}}.

## Firmas

{{#each signers}}
Cliente: {{name}}

Firma: ______________________________ Fecha: ____________________

{{/each}}

Por {{company_display_name}}:

Nombre y cargo: {{company_signer_name}}, {{company_signer_role}}

Firma: ______________________________ Fecha: ____________________

---

{{company_display_name}} · Certificado {{certificate_number}} · Contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
