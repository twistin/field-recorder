# Arquitectura de sincronización offline

## Estados

Cada `FieldSession` se conserva primero en IndexedDB (`field-session-atlas`).
Los estados de media (`cloudSyncStatus`) y catálogo (`catalogSyncStatus`) son
independientes:

```mermaid
stateDiagram-v2
  [*] --> local-only
  local-only --> pending: guardar/cambiar sesión
  pending --> syncing: iniciar reintento
  error --> syncing: reintentar
  syncing --> synced: respuesta 2xx
  syncing --> error: fallo HTTP/red/Blob
  synced --> pending: cambia media o metadatos
```

La transición `syncing -> error` no elimina datos ni convierte un fallo remoto
en éxito: la sesión local permanece disponible para reintentar. El flujo
completo es:

1. Guardar la sesión y sus `Blob` en IndexedDB.
2. Marcar media y catálogo como `pending`.
3. Subir fotos/audio a Vercel Blob (`syncSessionToCloud`) y guardar las rutas
   recibidas en IndexedDB.
4. Publicar el manifiesto sin `Blob` en Neon mediante `/api/catalog/session`
   (`syncSessionToCatalog`).
5. Solo después de una respuesta 2xx, persistir `synced`; ante error persistir
   `error` y el mensaje para el siguiente reintento.

## Relación de almacenes

| Almacén | Propósito | Contenido |
| --- | --- | --- |
| `field-session-atlas` | Fuente local y cola de trabajo offline | Sesiones completas, `Blob` de audio/fotos y estados de sync |
| `field-recorder-atlas` | Grabaciones locales independientes | Grabaciones capturadas/importadas (`StoredRecording`) y sus `Blob` |

`field-recorder-atlas` no sustituye a `field-session-atlas`: sus grabaciones
son insumos locales que pueden incorporarse a una sesión, mientras que la
sesión y sus estados pendientes viven en `field-session-atlas`. Ningún estado
pendiente depende de una respuesta de red.
