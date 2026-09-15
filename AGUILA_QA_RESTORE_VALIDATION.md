# ÁGUILA QA Restore Validation

- EMULATOR_AUTH_HOST=127.0.0.1:9099
- EMULATOR_DATABASE_HOST=127.0.0.1:9000
- EMULATOR_UI_HOST=127.0.0.1:4000
- ACCOUNT=qa.aguila.20260822@example.com
- DETERMINANTE=99922
- QA_MODE=true
- DATABASE_TARGET=EMULATOR

## Hashes

- BASELINE_HASHES: `{"PRODUCTOS_HASH":"f2e25366c34dca5c96fa3afc8c48ac9d50dd08ae0cebb6b5576a95feffabfecc","MOVIMIENTOS_HASH":"3cbaea33915e678952b6bce3a68e34b8648a18d05d98e743811c4eaccb9934cc","AUDITORIAS_HASH":"fbeceb6f6731e727b906cf220dfdeca48f7082c45016d19eed0054ca487421ae","AUDITORIAS_COMPLETADAS_HASH":"18ef930951daec7715144853404c95dcf5c8f23e012723c205c8c67ebddbbd1e"}`
- MODIFIED_HASHES: `{"PRODUCTOS_HASH":"82c537ce36d17768203124452ac8d69d4e86f466b3715ca13ab5d77e26524889","MOVIMIENTOS_HASH":"da408c35ce8fc23c1d720e657a200d318dbfcb380c58a052bd06beb416b235e1","AUDITORIAS_HASH":"ba3c4a4d5455207370685db81b297b6b5788fd263e8086ebb5772177961033e9","AUDITORIAS_COMPLETADAS_HASH":"18ef930951daec7715144853404c95dcf5c8f23e012723c205c8c67ebddbbd1e"}`
- RESTORED_HASHES: `{"PRODUCTOS_HASH":"f2e25366c34dca5c96fa3afc8c48ac9d50dd08ae0cebb6b5576a95feffabfecc","MOVIMIENTOS_HASH":"3cbaea33915e678952b6bce3a68e34b8648a18d05d98e743811c4eaccb9934cc","AUDITORIAS_HASH":"fbeceb6f6731e727b906cf220dfdeca48f7082c45016d19eed0054ca487421ae","AUDITORIAS_COMPLETADAS_HASH":"18ef930951daec7715144853404c95dcf5c8f23e012723c205c8c67ebddbbd1e"}`
- RESTORE_1_HASHES: `{"PRODUCTOS_HASH":"f2e25366c34dca5c96fa3afc8c48ac9d50dd08ae0cebb6b5576a95feffabfecc","MOVIMIENTOS_HASH":"3cbaea33915e678952b6bce3a68e34b8648a18d05d98e743811c4eaccb9934cc","AUDITORIAS_HASH":"fbeceb6f6731e727b906cf220dfdeca48f7082c45016d19eed0054ca487421ae","AUDITORIAS_COMPLETADAS_HASH":"18ef930951daec7715144853404c95dcf5c8f23e012723c205c8c67ebddbbd1e"}`
- RESTORE_2_HASHES: `{"PRODUCTOS_HASH":"f2e25366c34dca5c96fa3afc8c48ac9d50dd08ae0cebb6b5576a95feffabfecc","MOVIMIENTOS_HASH":"3cbaea33915e678952b6bce3a68e34b8648a18d05d98e743811c4eaccb9934cc","AUDITORIAS_HASH":"fbeceb6f6731e727b906cf220dfdeca48f7082c45016d19eed0054ca487421ae","AUDITORIAS_COMPLETADAS_HASH":"18ef930951daec7715144853404c95dcf5c8f23e012723c205c8c67ebddbbd1e"}`
- RESTORE_3_HASHES: `{"PRODUCTOS_HASH":"f2e25366c34dca5c96fa3afc8c48ac9d50dd08ae0cebb6b5576a95feffabfecc","MOVIMIENTOS_HASH":"3cbaea33915e678952b6bce3a68e34b8648a18d05d98e743811c4eaccb9934cc","AUDITORIAS_HASH":"fbeceb6f6731e727b906cf220dfdeca48f7082c45016d19eed0054ca487421ae","AUDITORIAS_COMPLETADAS_HASH":"18ef930951daec7715144853404c95dcf5c8f23e012723c205c8c67ebddbbd1e"}`
- FINAL_HASHES: `{"PRODUCTOS_HASH":"f2e25366c34dca5c96fa3afc8c48ac9d50dd08ae0cebb6b5576a95feffabfecc","MOVIMIENTOS_HASH":"3cbaea33915e678952b6bce3a68e34b8648a18d05d98e743811c4eaccb9934cc","AUDITORIAS_HASH":"fbeceb6f6731e727b906cf220dfdeca48f7082c45016d19eed0054ca487421ae","AUDITORIAS_COMPLETADAS_HASH":"18ef930951daec7715144853404c95dcf5c8f23e012723c205c8c67ebddbbd1e"}`

QA_BASELINE_CAPTURE_PASS

QA_WRITE_PROBE_PASS

QA_RESTORE_PROVEN_PASS

QA_RESTORE_IDEMPOTENCY_PASS

QA_WRITE_GUARD_RUNTIME_PASS

QA_FINAL_HASH_MATCH_PASS

## Write guard results

| Caso | Resultado | Request enviado |
| --- | --- | --- |
| determinante 5232 | QA_WRITE_BLOCKED before request | no |
| determinante 99921 | QA_WRITE_BLOCKED before request | no |
| determinante vacío | QA_WRITE_BLOCKED before request | no |
| determinante null | QA_WRITE_BLOCKED before request | no |
| ruta raíz | QA_WRITE_BLOCKED before request | no |
| usuarios/otroUsuario | QA_WRITE_BLOCKED before request | no |
| target no-localhost | QA_RESTORE_BLOCKED before request | no |

## Emulator operations

| Operación | Método | Ruta | Destino | Estado |
| --- | --- | --- | --- | --- |
| BASELINE_LOAD | DELETE | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| BASELINE_LOAD | PUT | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| BASELINE_LOAD | DELETE | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| BASELINE_LOAD | PUT | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| BASELINE_LOAD | DELETE | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| BASELINE_LOAD | PUT | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| GUARANTEED_RESTORE | DELETE | `productos/99922` | http://127.0.0.1:9000 | verified-by-harness |
| GUARANTEED_RESTORE | PUT | `productos/99922` | http://127.0.0.1:9000 | verified-by-harness |
| GUARANTEED_RESTORE | DELETE | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-harness |
| GUARANTEED_RESTORE | PUT | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-harness |
| GUARANTEED_RESTORE | DELETE | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-harness |
| GUARANTEED_RESTORE | PUT | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-harness |
| WRITE_PROBE_PRODUCT | PUT | `productos/99922/__qa_restore_probe_product` | http://127.0.0.1:9000 | 200 |
| WRITE_PROBE_MOVEMENT | PUT | `movimientos/99922/__qa_restore_probe_movement` | http://127.0.0.1:9000 | 200 |
| MODIFY_QA_STOCK_FAKE | PATCH | `productos/99922/QA-000000000002/lotes/qa-normal-a` | http://127.0.0.1:9000 | 200 |
| WRITE_PROBE_AUDIT | PUT | `auditorias/99922/__qa_restore_probe_audit` | http://127.0.0.1:9000 | 200 |
| VERIFY_PROBE | GET | `productos/99922` | http://127.0.0.1:9000 | 200 |
| VERIFY_PROBE | GET | `movimientos/99922` | http://127.0.0.1:9000 | 200 |
| VERIFY_PROBE | GET | `auditorias/99922` | http://127.0.0.1:9000 | 200 |
| RESTORE_1 | DELETE | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_1 | PUT | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_1 | DELETE | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_1 | PUT | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_1 | DELETE | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_1 | PUT | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_2 | DELETE | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_2 | PUT | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_2 | DELETE | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_2 | PUT | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_2 | DELETE | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_2 | PUT | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_3 | DELETE | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_3 | PUT | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_3 | DELETE | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_3 | PUT | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_3 | DELETE | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| RESTORE_3 | PUT | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| FINAL_RESTORE | DELETE | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| FINAL_RESTORE | PUT | `productos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| FINAL_RESTORE | DELETE | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| FINAL_RESTORE | PUT | `movimientos/99922` | http://127.0.0.1:9000 | verified-by-restore |
| FINAL_RESTORE | DELETE | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |
| FINAL_RESTORE | PUT | `auditorias/99922` | http://127.0.0.1:9000 | verified-by-restore |

FIREBASE_PRODUCTION_WRITES=0

EMULATOR_WRITES=40

Todos los destinos registrados usan http://127.0.0.1:9000. Las operaciones bloqueadas no construyeron ni enviaron una solicitud.

AGUILA_QA_ENVIRONMENT_READY
