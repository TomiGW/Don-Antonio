# Arquitectura y decisiones

## Qué crece realmente (estimación a validar con el cliente)

| Dato | Tamaño | Crecimiento |
|---|---|---|
| Filas (ventas, ítems, stock) | ~1,5 KB por ticket con índices | 300 tickets/día ≈ 165 MB/año → ~2 GB en 10 años |
| PDF/fotos de tickets | ~50 KB por ticket | ≈ 5 GB/año |

Los archivos, no la base, son lo que consume espacio. Por eso viven en un **block volume** (VM web) y no en Object Storage (20 GB gratis compartidos con backups y releases). Si el volumen se llena: ampliarlo (gratis hasta el tope de 200 GB) y después archivar tickets viejos a la PC.

Costo techo si se excede el free tier: ~US$0,025/GB/mes de block volume (100 GB extra ≈ US$2,5/mes).

## Dónde vive la base de datos

| Opción | Decisión | Motivo |
|---|---|---|
| DB primaria en la PC del local + cola en la nube | Descartada | Egress cerrado + NAT/IP dinámica, punto único de falla, cola offline con conflictos de stock. La PC es **destino de backups**, no DB central. |
| Oracle Autonomous DB | Descartada | Tope duro de 20 GB, motor Oracle, sin plan de escape. |
| **PostgreSQL en 2.ª VM A1 (privada)** | **Elegida** | Postgres estándar, hasta ~30–100 GB sin costo, aislada de la web, control de backups. |
| DB gestionada externa gratis | Descartada | Planes gratuitos más chicos que lo propio (≈0,5–1 GB) y exigirían abrir egress a Internet. |

## Cupo A1 (2 OCPU / 12 GB según Oracle, verificar)

web 1 OCPU / 6 GB + db 1 OCPU / 6 GB = cupo completo. Si Oracle lo vuelve a modificar, ajustar `ocpus`, `memory_in_gbs`, `db_ocpus`, `db_memory_in_gbs`; las quotas (`enable_quotas`) impiden pasarse.

## Backups: 3 copias sin terceros

1. Dump cifrado diario → Object Storage (lifecycle por prefijo `daily/ weekly/ monthly/`).
2. Snapshots semanales de los volúmenes (cupo gratuito limitado: 3 + 2).
3. PC del local, por pull: verifica SHA-256 y recién entonces purga el bucket de tránsito.

Cifrado con la clave **pública** del dueño: ni el servidor ni el bucket pueden descifrar. RPO 24 h, RTO < 1 h. PITR (WAL archiving) queda como mejora opcional.

## Alertas y gasto

Pay-As-You-Go con budget de US$1 (aviso), quotas (freno duro) y alarmas de Monitoring sobre métricas custom (`don_antonio`) que publican las VMs cada hora.

## Imágenes del backend

Se publican en ghcr.io (PC/contingencia) y como tarball en el bucket de releases (la VM web no puede salir a Internet). La VM es **arm64** y la PC **amd64**: el workflow construye ambas arquitecturas.
