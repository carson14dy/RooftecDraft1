<!-- BEGIN PRINTED DOCUMENT -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Contrato de techado

<!-- statute's words requirement: the date of the transaction and the seller's name and address must show (SDCL 37-24-5.3(1); 16 CFR 429.1(a), both re-read 2026-11-17). The labels around them are drafted. -->
- Fecha de esta transacción: {{transaction_date}}
- Vendedor: {{seller_name}}, {{seller_address}}
- Número de contrato: {{agreement_number}}
- Número de trabajo: {{job_number}}
- Elaborado a partir de la versión {{quote_version_number}} de la cotización, aprobada el {{quote_approved_on}}. Huella digital de la cotización: {{quote_fingerprint}}

## 1. Las palabras que usamos {{pending_counsel}}

En este contrato, "usted" se refiere a cada persona que firma abajo como cliente. "Nosotros", "nos" y "la empresa" se refieren a {{seller_name}}. "La propiedad" es la casa en la dirección indicada en la sección 2. "El trabajo" es el trabajo de techado descrito en la sección 3, junto con cualquier cambio hecho mediante una orden de cambio firmada. "Este contrato" se refiere a este documento, a los anexos enumerados en la sección 18 y a cada orden de cambio firmada.

## 2. La propiedad y quién firma {{pending_counsel}}

- Propiedad: {{property_address}}
{{#each signers}}
- Firmante del cliente: {{name}} ({{relationship}})
{{/each}}
- Titularidad verificada: {{owner_check_source}} el {{owner_check_date}}

Cada persona que firma como cliente declara que es dueña de la propiedad, o que tiene el permiso por escrito de todos los dueños para encargar este trabajo.

Si firma más de una persona como cliente, cada una de ustedes es responsable de todo el contrato.

## 3. El trabajo {{pending_counsel}}

Quitaremos el techo viejo e instalaremos un techo nuevo en las secciones indicadas abajo, como se describe en la versión {{quote_version_number}} de la cotización.

Un "cuadro" son 100 pies cuadrados de superficie del techo. La "pendiente" es cuántas pulgadas sube el techo por cada 12 pulgadas de recorrido horizontal.

{{#each sections}}
- {{section_name}}: {{system}}, {{squares}}, {{pitch}}
{{/each}}

**Materiales.** 
- Producto de tejas: {{product}}
- Color: {{colour}}
{{#each material_lines}}
- {{line_name}}: {{line_detail}}
{{/each}}
- Artículos que aún faltan por elegir: {{items_to_choose}}. Usted los elige, y nosotros anotamos su elección en una hoja de selección firmada antes de hacer el pedido. Una elección que cambie el precio se hace mediante una orden de cambio.

**Extras.**
{{#if extras_none}}
Ninguno.
{{else}}{{#if extras_set}}
{{#each extras}}
- {{extra_name}}: {{extra_amount}}
{{/each}}
{{else}}
Extras: sin definir
{{/if}}{{/if}}

**Trabajo no incluido.** 
Lo siguiente no forma parte de este contrato:
{{#each work_not_included}}
- {{item}}: {{reason}}
{{/each}}

## 4. El precio {{pending_counsel}}

- Reemplazo del techo: {{roof_price}}
- Extras: {{#if extras_none}}Ninguno.{{else}}{{extras_total}}{{/if}}
- Impuesto especial (excise) del contratista: {{excise_line}} 
- **Precio total del contrato: {{total_price}}**

El total es el precio completo del trabajo. Cualquier impuesto especial (excise) del contratista está incluido en el total y nunca se suma aparte.

El total cubre todo lo que está en la sección 3. Solo cambia mediante una orden de cambio firmada, o por trabajo de condiciones ocultas conforme a la sección 8.

## 5. Cómo y cuándo paga usted {{pending_counsel}}

{{#if payment_schedule_set}}
Usted paga el total en tres pagos:
{{#each installments}}
- {{installment_name}}: {{installment_amount}}, pagadero {{due_upon}}
{{/each}}
{{else}}
Calendario de pagos: sin definir
{{/if}}

Pague con cheque a nombre de {{company_display_name}}.

Le enviamos una factura por cada pago y le damos un recibo por cada pago que recibimos. Una factura es una solicitud de pago. No es prueba de que usted haya pagado.

Usted puede pedirnos una renuncia de gravamen cada vez que haga un pago. Una renuncia de gravamen es un papel firmado en el que renunciamos a nuestro derecho de reclamar un gravamen (derecho de retención) sobre su propiedad por la cantidad que usted pagó.

## 6. Fechas {{pending_counsel}}

- Fecha de inicio: se fija después del período de cancelación.
- Tiempo estimado en el sitio una vez que comience el trabajo: {{estimated_work_days}}
- Terminación estimada: {{estimated_completion}}

No pedimos materiales ni comenzamos el trabajo bajo este contrato hasta que haya terminado el plazo para cancelar que comienza cuando se firma este contrato. El trabajo de emergencia que usted pida por escrito mediante una autorización de emergencia aparte no forma parte de este contrato. Le diremos la fecha de inicio tan pronto como se fije. 

No quitamos un techo con lluvia, viento fuerte u otro clima que no sea seguro para el trabajo o para su casa. El clima puede mover la fecha de inicio y la fecha de terminación. Cuando esto ocurra, le avisaremos las nuevas fechas.

## 7. Permiso {{pending_counsel}}

Obtenemos el permiso de construcción de la Ciudad de Sioux Falls para este trabajo antes de comenzar, y coordinamos la inspección de la Ciudad. La tarifa del permiso es {{permit_fee_treatment}}.

## 8. Condiciones ocultas {{pending_counsel}}

Algunos problemas no se pueden ver hasta que se quita el techo viejo, como las tablas de la base del techo podridas o rotas. Si encontramos alguno, cubrimos el área abierta para protegerla del clima, tomamos fotos y se las mostramos a usted.

{{#if hidden_condition_prices_set}}
Reemplazamos la base del techo dañada a estos precios unitarios, hasta el límite que se indica abajo, sin una orden de cambio. Le mostramos las fotos y la cantidad en su factura.
{{#each hidden_condition_prices}}
- {{item}}: {{unit_price}} por {{unit}}
{{/each}}
- Límite sin una orden de cambio: {{hidden_condition_limit}}

Cualquier trabajo de condiciones ocultas por encima de ese límite necesita primero una orden de cambio firmada.
{{else}}
Precios unitarios de condiciones ocultas: sin definir. No hacemos ningún trabajo de condiciones ocultas que aumente el precio, a menos que usted firme primero una orden de cambio para ese trabajo.
{{/if}}

## 9. Cambios en el precio de los materiales {{pending_counsel}}

Cambios en el precio de los materiales: {{material_price_change_rule}}

## 10. Cambios en el trabajo {{pending_counsel}}

Los cambios en el trabajo se hacen solamente mediante una orden de cambio firmada.

Una orden de cambio enumera lo que se agrega o se quita y muestra el precio del contrato antes del cambio, la cantidad del cambio y el precio del contrato después del cambio. Usted y nosotros la firmamos. Cualquier cambio de precio se suma o se resta de su pago final. Su depósito y sus pagos de avance no cambian.

Nadie del equipo de trabajo puede aceptar un cambio en nuestro nombre.

## 11. Su parte {{pending_counsel}}

- Permítanos a nosotros y al equipo de trabajo el acceso al techo, a la entrada de vehículos y al patio en los días de trabajo.
- Saque los vehículos de la entrada y aléjelos de la casa antes de que llegue el equipo.
- Mantenga a los niños y a las mascotas lejos del área de trabajo y dentro de la casa mientras el equipo trabaja.
- Cubra o mueva los objetos que estén en el ático y en los cuartos debajo del techo. Al quitar el techo puede caer polvo y escombros pequeños.
- Quite los cuadros y los estantes de las paredes debajo del techo, que pueden vibrar durante el trabajo.
- Avísenos antes de comenzar de cualquier cosa que debamos saber, como un tragaluz, una antena parabólica, paneles solares o líneas subterráneas cerca de la entrada de vehículos.

## 12. Nuestra parte: protección y limpieza {{pending_counsel}}

- Protegemos su jardín, sus paredes y sus ventanas durante la remoción del techo hasta donde el sitio lo permita.
- Limpiamos cada día de trabajo, y al terminar el trabajo barremos el patio y la entrada de vehículos con un imán para recoger clavos.
- Retiro y desecho del techo viejo: {{disposal_treatment}}

Si usted cree que nuestro trabajo dañó su propiedad, avísenos lo antes posible. Lo revisaremos con usted y repararemos el daño que causamos.

## 13. Garantías {{pending_counsel}}

- **Nuestra mano de obra.** Garantía de mano de obra: {{warranty_term}}. Nuestra garantía de mano de obra cubre solamente nuestro trabajo de instalación, en los términos escritos en ella. Usted puede leerla antes de firmar, y le damos su copia cuando el trabajo esté terminado.
- **Los materiales.** Los productos de techado tienen la garantía propia del fabricante, que es un documento aparte del fabricante. No le agregamos nada. Cuando el fabricante ofrece el registro sin costo, registramos la garantía por usted y le damos la constancia del registro. Registro con el fabricante: {{manufacturer_registration}}

## 14. Deducibles del seguro {{pending_counsel}}

No anunciamos ni prometemos pagar ni reembolsar todo o parte de un deducible del seguro. Si un reclamo de seguro paga por cualquier parte de este trabajo, usted paga su propio deducible. No lo cubriremos con un precio más bajo, un crédito, un regalo, un pago ni de ninguna otra manera.

La ley de Dakota del Sur declara nulo un contrato de techado si el techador promete pagar o reembolsar cualquier parte del deducible del seguro del cliente.

## 15. Daños por tormenta y seguro {{pending_counsel}}

- ¿Este trabajo es para reparar daños por tormenta? {{storm_answer}}
- ¿El seguro paga alguna parte de este trabajo? {{insurance_answer}}

Una respuesta de "desconocido" se trata como "sí" para el aviso de daños por tormenta, para que usted reciba ese aviso y su derecho de cancelar.

{{#if insurance_funded}}
El seguro paga una parte o la totalidad de este trabajo. El anexo de trabajo financiado por el seguro, firmado junto con este contrato, forma parte de este contrato.
{{/if}}

## 16. Su derecho de cancelar {{pending_counsel}}

Usted tiene el derecho de cancelar este contrato como se explica en el aviso de cancelación adjunto{{#if storm_notice_required}} y en el aviso de cancelación adjunto para contratos de techado por daños de tormenta{{/if}}. Cada aviso viene en dos copias. Guarde una copia. Para cancelar, firme y feche la otra copia y envíela por correo o entréguela a nosotros en la dirección que aparece en el aviso, o envíenos cualquier otro aviso por escrito en el que diga que no desea continuar.

Fecha límite para cancelar impresa en su aviso de venta a domicilio: {{cancel_by_date}}. 

Nada en este contrato le quita ni le limita ningún derecho de cancelar que la ley le dé.

## 17. Copias electrónicas {{pending_counsel}}

Le damos copias en papel de este contrato y de los avisos cuando usted firma. Le enviamos documentos de forma electrónica solamente si usted ha aceptado recibirlos de esa manera, y usted puede pedir papel en cualquier momento.

## 18. El contrato completo {{pending_counsel}}

Este contrato se compone de:
- este documento;
- el aviso de cancelación, dos copias;
{{#if storm_notice_required}}
- el aviso de cancelación para contratos de techado por daños de tormenta, dos copias;
{{/if}}
{{#if insurance_funded}}
- el anexo de trabajo financiado por el seguro;
{{/if}}
{{#if selection_sheet}}
- la hoja de selección de materiales y color con fecha {{selection_sheet_date}};
{{/if}}
- cada orden de cambio que usted y nosotros firmemos más adelante.

Solo vale lo que está escrito en este contrato. Una promesa verbal forma parte de este contrato únicamente si está escrita aquí o en una orden de cambio firmada.

Precio válido hasta: {{price_valid_until}}. Este contrato solo se puede firmar en esa fecha o antes.

Todas las fechas y horas en este contrato son hora del Centro.

## 19. Firmas

{{#if storm_notice_required}}
<!-- statute's words: SDCL 37-24-51, re-read 2026-11-17 at https://sdlegislature.gov/api/Statutes/37-24-51.html. FORMAT: bold type of at least 10 points. The customer must be given this statement, and the two-copy storm notice (D08), before signing. Prints when the storm or insurance answer is yes or unknown (outline section 3; unknown-as-yes: approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)). Never edit; never add "pending counsel" inside it. -->
**Usted puede cancelar este contrato dentro de las setenta y dos horas después de que usted: (a) haya celebrado el contrato; o (b) haya sido notificado de que su aseguradora de la propiedad le ha negado la cobertura de su reclamo, en todo o en parte, para pagar los bienes y servicios que se proporcionarán conforme a este contrato. Vea el formulario de aviso de cancelación adjunto para una explicación de este derecho.**
{{/if}}

{{#each signers}}
**Cliente: {{name}} ({{relationship}})**

He leído este contrato. Recibí una copia completa del mismo, y dos copias completas del aviso de cancelación{{#if storm_notice_required}} y dos copias completas del aviso de cancelación para contratos de techado por daños de tormenta{{/if}}. Se me explicó en voz alta mi derecho de cancelar.

<!-- statute's words: SDCL 37-24-5.3(1), re-read 2026-11-17 at https://sdlegislature.gov/api/Statutes/37-24-5.3.html. The same words are in 16 CFR 429.1(a), re-read 2026-11-17 at https://www.law.cornell.edu/cfr/text/16/429.1, in sentence case; the South Dakota capitals are used so one statement serves both. FORMAT: bold type of at least 10 points, in immediate proximity to the customer's signature space; it prints directly above every customer signer's signature line, so it stays beside each signature on any page. Prints on every agreement. Never edit; never add "pending counsel" inside it. -->
**USTED, EL COMPRADOR, PUEDE CANCELAR ESTA TRANSACCIÓN EN CUALQUIER MOMENTO ANTES DE LA MEDIANOCHE DEL TERCER DÍA HÁBIL DESPUÉS DE LA FECHA DE ESTA TRANSACCIÓN. VEA EL FORMULARIO DE AVISO DE CANCELACIÓN ADJUNTO PARA UNA EXPLICACIÓN DE ESTE DERECHO.**

Firma: ______________________________ Fecha y hora: ____________________

{{/each}}

**Por {{seller_name}}**

Nombre y cargo: {{company_signer_name}}, {{company_signer_role}}

Firma: ______________________________ Fecha y hora: ____________________

---

<!-- drafted. Page footer on every page. The rules pack line and the meaning of the pending-counsel label print here once per page, never inside a statute's words (outline rule 8). -->
{{company_display_name}} · Contrato {{agreement_number}} · Versión {{quote_version_number}} de la cotización · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
