

**{{company_display_name}}**
{{seller_name}} 
{{seller_address}}
Teléfono {{company_phone}} · Correo electrónico {{company_email}}
Licencia de contratista de la ciudad: {{city_licence_number}} · Licencia estatal de impuesto especial (excise): {{state_excise_licence_number}}

## Constancia de ejecución

| | |
|---|---|
| Contrato | {{agreement_number}}, versión {{contract_version_number}} del contrato |
| Propiedad | {{property_address}} |
| Huella digital del contrato | {{contract_fingerprint}} |
| Huella digital del aviso de venta a domicilio | {{notice_d07_fingerprint}} |
| Huella digital del aviso de daños por tormenta | {{notice_d08_fingerprint}} |
| Respuesta sobre tormenta · Respuesta sobre seguro | {{storm_answer}} · {{insurance_answer}} |
| Idioma de la conversación de ventas | {{sales_talk_language}} |
| Paquete de reglas | {{rules_pack_version}} |

### Cada firmante cliente

{{#each signers}}
**{{name}}**, {{relationship}}

| | |
|---|---|
| Verificación de propietario | {{owner_check_source}}, {{owner_check_date}} {{#if not_owner}}· Advertencia: este firmante no aparece como propietario{{/if}} |
| Aviso de venta a domicilio: se entregaron dos copias | {{d07_handed_at}} |
| Aviso de daños por tormenta y declaración de 72 horas: se entregaron dos copias | {{d08_handed_at}} |
| Aviso oral dado | por {{oral_notice_by}} el {{oral_notice_at}} (constancia {{oral_notice_record}}) |
| El firmante confirmó haber recibido los avisos | {{notice_acknowledged_at}} |
| Firmado | {{signed_at}}, por {{signing_method}} |
| Consentimiento para registros electrónicos | {{erecords_consent_state}} |
| Copia ejecutada recibida | {{executed_copy_delivery}} |

{{/each}}

### Contrafirma de la empresa

| | |
|---|---|
| Contrafirmado por | {{company_signer_name}}, {{company_signer_role}} |
| Contrafirmado el | {{company_signed_at}} |
| Contrato ejecutado el | {{executed_at}} |

### Plazos de cancelación y retención de pedidos {{pending_counsel}}

| Derecho | Comienza | Termina |
|---|---|---|
| Derecho de cancelar la venta a domicilio (SDCL 37-24-5.4; 16 CFR 429.1) | {{transaction_date}} | Medianoche al final del {{cancel_by_date}} |
| Derecho por daños de tormenta, desde la firma (SDCL 37-24-51(1)) | {{executed_at}} | {{storm_signing_window_ends}} |
| Derecho por daños de tormenta, desde la negativa de una aseguradora (SDCL 37-24-51(2)) | Cuando se informa al cliente de una negativa: {{insurer_denial_notified_at}} | 72 horas después: {{storm_denial_window_ends}} |
| Retención de pedidos y despacho | {{executed_at}} | {{order_hold_release}} |
| Anulación de la retención por el dueño | {{order_hold_override}} | |

{{#if emergency_authorization}}
Autorización de trabajo de emergencia: {{emergency_authorization_number}}, declaración escrita a mano recibida el {{statement_received_at}}. Ese trabajo de emergencia está bajo su propia autorización y no forma parte de este contrato. La retención de este contrato no cambia por ello.

{{/if}}

### Documento de registro

| | |
|---|---|
| Documento de registro | {{paper_of_record}} |
| Fotos de las páginas firmadas | {{signed_page_photos}} |
| Dónde se guardan los originales | {{originals_location}} |

{{company_display_name}} · Constancia de ejecución del contrato {{agreement_number}} · Huella digital {{document_fingerprint}} · Paquete de reglas {{rules_pack_version}}{{pending_counsel}} · Página {{page}} de {{pages}}
Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.
