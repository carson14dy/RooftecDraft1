<!-- BEGIN PRINTED DOCUMENT. Body in regular type, 11 or 12 point. The title in bold, at least 14 point, at the top of the first page; the term in bold (good practice under 15 U.S.C. 2303(a), "clearly and conspicuously"). -->

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

# Garantía limitada de mano de obra 

{{#if sample}}
**Muestra. Su garantía propia se emite cuando el trabajo esté terminado.**

{{#if labor_warranty_years}}**Plazo: {{warranty_term}} a partir del día en que su techo esté terminado y listo para usarse.**{{else}}**Garantía de mano de obra: no definida.**{{/if}}
{{else}}
**Plazo: {{warranty_term}} a partir del {{start_date}}, hasta el {{end_date}}.**
{{/if}}

- Número de garantía: {{warranty_number}}
- Propiedad: {{property_address}}
- Contrato: {{agreement_number}} · Número de trabajo: {{job_number}}

## 1. Quién da esta garantía {{pending_counsel}}

{{seller_name}} da esta garantía. Nosotros mismos la respaldamos. Ningún fabricante, proveedor ni cuadrilla da esta garantía.

## 2. A quién cubre {{pending_counsel}}

{{#if transferable}}
Esta garantía cubre a {{owner_names}}, los dueños de la propiedad cuando se hizo el trabajo. Si la propiedad se vende durante el plazo, la garantía pasa al nuevo dueño por el resto del plazo.
{{else}}
Esta garantía cubre a {{owner_names}}, los dueños de la propiedad cuando se hizo el trabajo. No pasa a un dueño posterior de la propiedad.
{{/if}}

## 3. Qué cubre {{pending_counsel}}

Esta garantía cubre nuestra mano de obra: la manera en que instalamos el techo. Cubre las secciones del techo que instalamos en este trabajo:

{{#each scope_sections}}
- {{section_name}}, {{squares}}
{{/each}}

Si, durante el plazo, una gotera u otro defecto es causado por la manera en que instalamos el techo, esta garantía lo cubre. Algunos ejemplos son un tapajuntas (flashing) que instalamos y que se afloja, tejas que instalamos y que no se sujetaron como lo exigen las instrucciones del fabricante, y una gotera en una parte del techo que instalamos.

## 4. Qué no cubre {{pending_counsel}}

Esta garantía no cubre:

- **Los productos del techo en sí.** Un defecto en las tejas, el material de subcapa u otros productos lo cubre la garantía del fabricante, no esta. Vea la sección 9.
- **Tormentas y otros eventos.** Daños por granizo, por viento más fuerte de lo que los productos están hechos para resistir, por caída de árboles o ramas, por incendio, o por otros eventos que no controlamos.
- **Trabajo de terceros.** Daños causados por cualquier persona que no sea nosotros o nuestra cuadrilla, incluido el trabajo hecho en el techo después de que terminemos, como antenas, antenas parabólicas, paneles solares, canalones u otros accesorios.
- **Partes de la casa que no reemplazamos.** La estructura, cualquier entablado que no reemplazamos, chimeneas, tragaluces, paredes y cualquier otra cosa fuera de nuestro trabajo. Estos puntos de su contrato no formaron parte de nuestro trabajo: {{#each work_not_included}}{{item}}; {{/each}}
- **Condiciones dentro de la casa.** Condensación, humedad o acumulación de hielo causadas por la ventilación o el aislamiento del ático que no formaron parte de nuestro trabajo.
- **Falta de cuidado.** Daños por caminar sobre el techo, por canalones tapados, o por no avisar de un problema cuando se encontró.
- **Desgaste normal y apariencia.** Desteñido, diferencias de color, manchas, musgo o algas, y el desgaste normal.

## 5. Qué puede terminar esta garantía antes de tiempo {{pending_counsel}}

{{#if transferable}}
Nada termina esta garantía completa antes de tiempo. Si la propiedad se vende durante el plazo, la garantía pasa al nuevo dueño por el resto del plazo (sección 2).
{{else}}
Nada termina esta garantía completa antes de tiempo, salvo la venta de la propiedad. Si la propiedad se vende durante el plazo, esta garantía termina el día de la venta, porque no pasa a un nuevo dueño (sección 2).
{{/if}}

Un problema indicado en la sección 4 no está cubierto, pero el resto de esta garantía sigue en vigor.

Si alguien que no sea nosotros repara o cambia una parte del techo que instalamos, esta garantía ya no cubre esa parte. Sigue cubriendo el resto del techo que instalamos.

{{#if requires_payment_in_full}}
Esta garantía no se aplica hasta que el contrato esté pagado en su totalidad (sección 7). Una vez pagado en su totalidad, la garantía cubre todo el plazo desde su fecha de inicio.
{{/if}}

## 6. Qué haremos {{pending_counsel}}

Si algo cubierto por esta garantía falla durante el plazo, haremos lo siguiente:

1. Venir a revisarlo dentro de un tiempo razonable después de que usted nos avise. Si está entrando agua, pondremos una cubierta temporal tan pronto como lo permitan el clima y la seguridad.
2. Decirle por escrito si el problema está cubierto y, si no lo está, por qué.
3. Reparar el defecto sin costo para usted por nuestra mano de obra ni por los materiales que la reparación necesite. Si una reparación no lo soluciona, reemplazaremos la parte afectada del techo que instalamos.

{{#if limit_indirect_damages}}
<!-- counsel to confirm (option 2, off by default). The second sentence is the statute's words: 16 CFR 701.3(a)(8), https://www.law.cornell.edu/cfr/text/16/701.3, re-read 2026-11-17. Do not edit. -->
**Esta garantía no paga los daños a otros bienes, como cielos rasos, paredes o pertenencias, ni otras pérdidas indirectas causadas por un defecto.** Algunos estados no permiten la exclusión ni la limitación de los daños incidentales o consecuentes, por lo que es posible que la limitación o exclusión anterior no se aplique a usted.
{{/if}}

## 7. Cuándo empieza y cuánto dura {{pending_counsel}}

Esta garantía empieza el {{start_date}}, el día en que su techo estuvo terminado y listo para usarse, como se muestra en su certificado de terminación. {{#if labor_warranty_years}}Dura **{{warranty_term}}** y termina el {{end_date}}.{{else}}Garantía de mano de obra: no definida.{{/if}} Una reparación bajo esta garantía no inicia un nuevo plazo.

{{#if requires_payment_in_full}}

Esta garantía se aplica una vez que el contrato esté pagado en su totalidad.
{{/if}}

{{#if limit_implied_warranties}}
<!-- counsel to confirm (option 1, off by default). Must print on the face of the warranty in clear words (15 U.S.C. 2308(b), re-read 2026-11-17). The second sentence is the statute's words: 16 CFR 701.3(a)(7), re-read 2026-11-17. Do not edit. -->
**Cualquier garantía implícita sobre nuestra mano de obra dura solo lo mismo que esta garantía.** Algunos estados no permiten limitaciones sobre cuánto dura una garantía implícita, por lo que es posible que la limitación anterior no se aplique a usted.
{{/if}}

## 8. Cómo presentar un reclamo {{pending_counsel}}

1. Avísenos tan pronto como pueda después de encontrar el problema, y antes de que termine el plazo. Llame al {{company_phone}}, escriba a {{company_email}}, o escriba a {{company_display_name}}, {{seller_address}}.
2. Dígannos su nombre, la dirección de la propiedad, su número de garantía ({{warranty_number}}) y lo que usted ve. Las fotos ayudan.
3. Permítanos entrar a la propiedad, y al techo, para inspeccionarlo y repararlo.
4. Conserve esta garantía y su certificado de terminación.

Solo {{company_display_name}}, o una cuadrilla que enviemos, hace el trabajo de garantía. Si otra persona repara el problema sin consultarnos primero, no podemos cubrir esa reparación, y la sección 5 explica lo que eso significa para el resto del techo.

No usamos un programa externo de resolución de disputas.

## 9. La garantía del fabricante {{pending_counsel}}

Los productos del techo tienen la garantía propia del fabricante, que es un documento aparte. La cumple el fabricante, no {{company_display_name}}. {{manufacturer_registration}}

## 10. Sus derechos conforme a la ley {{pending_counsel}}

<!-- statute's words, used as good practice: 16 CFR 701.3(a)(9), https://www.law.cornell.edu/cfr/text/16/701.3, re-read 2026-11-17. Do not edit. -->
Esta garantía le da derechos legales específicos, y es posible que usted también tenga otros derechos que varían de un estado a otro.

Nada en esta garantía le quita un derecho que usted tenga conforme a su contrato o conforme a la ley de Dakota del Sur.

## Firma

Por {{company_display_name}}:

Nombre y cargo: {{company_signer_name}}, {{company_signer_role}}

Firma: ______________________________ Fecha: ____________________

---

{{company_display_name}} · Garantía {{warranty_number}} · Contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.

<!-- END PRINTED DOCUMENT -->
