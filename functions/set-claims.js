const admin = require('firebase-admin');
const fs = require('fs');
const path = require('path');

// Cargar variables y service account
const serviceAccountPath = path.join(__dirname, 'serviceAccountKey.json');

if (!fs.existsSync(serviceAccountPath)) {
  console.error("❌ Archivo no encontrado: functions/serviceAccountKey.json");
  console.error("Debes generar una nueva clave privada en Firebase Console -> Configuración del proyecto -> Cuentas de servicio, guardarla como 'serviceAccountKey.json' en la carpeta functions/");
  process.exit(1);
}

const serviceAccount = require(serviceAccountPath);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: `https://${serviceAccount.project_id}-default-rtdb.firebaseio.com` // O ajusta si la DB url es diferente
});

const args = process.argv.slice(2);
const command = args[0];

async function setAdminClaim(email) {
  try {
    const user = await admin.auth().getUserByEmail(email);
    await admin.auth().setCustomUserClaims(user.uid, { admin: true });
    console.log(`✅ Claim 'admin' asignado correctamente a ${email} (${user.uid})`);
  } catch (error) {
    console.error(`❌ Error al asignar admin a ${email}:`, error.message);
  }
}

async function migrateStores(apply = false) {
  try {
    console.log('🔍 Escaneando base de datos y usuarios de Auth...');
    
    // Obtener todos los perfiles de la RTDB
    const snapshot = await admin.database().ref('usuarios').once('value');
    const profiles = snapshot.val() || {};
    
    // Obtener todos los usuarios de Auth (paginación de 1000)
    let allAuthUsers = [];
    let pageToken;
    do {
      const listUsersResult = await admin.auth().listUsers(1000, pageToken);
      allAuthUsers = allAuthUsers.concat(listUsersResult.users);
      pageToken = listUsersResult.pageToken;
    } while (pageToken);

    console.log(`\nEncontrados ${allAuthUsers.length} usuarios en Auth y ${Object.keys(profiles).length} perfiles en RTDB.\n`);
    
    let count = 0;
    const storeCount = {};

    for (const authUser of allAuthUsers) {
      const profile = profiles[authUser.uid];
      if (!profile) continue;
      
      const determinante = profile.determinante;
      if (determinante) {
        storeCount[determinante] = (storeCount[determinante] || 0) + 1;
        
        const currentClaims = authUser.customClaims || {};
        if (currentClaims.store !== determinante) {
          if (apply) {
            currentClaims.store = determinante;
            await admin.auth().setCustomUserClaims(authUser.uid, currentClaims);
            console.log(`✅ Claim '{ store: "${determinante}" }' aplicado a ${authUser.email} (${authUser.uid})`);
          } else {
            console.log(`ℹ️ [Dry-Run] Se aplicaría '{ store: "${determinante}" }' a ${authUser.email} (${authUser.uid})`);
          }
          count++;
        } else {
           // Ya lo tiene, no hace falta re-aplicar
           if (!apply) console.log(`ℹ️ [Skipped] ${authUser.email} ya tiene el claim '{ store: "${determinante}" }'`);
        }
      } else {
        if (!apply) console.log(`⚠️ Usuario sin determinante en RTDB: ${authUser.email}`);
      }
    }

    console.log('\n📊 Resumen de tiendas (usuarios con determinante en RTDB):');
    Object.entries(storeCount).forEach(([store, num]) => {
      console.log(`   Tienda ${store}: ${num} usuarios`);
    });

    if (apply) {
      console.log(`\n✅ Migración completada. Se actualizaron ${count} usuarios.`);
    } else {
      console.log(`\nℹ️ Modo Dry-Run finalizado. Ejecuta 'node set-claims.js migrate --apply' para aplicar los ${count} cambios.`);
    }

  } catch (error) {
    console.error('❌ Error migrando tiendas:', error.message);
  }
}

async function run() {
  if (command === 'admin') {
    const email = args[1];
    if (!email) {
      console.error("Falta el correo. Uso: node set-claims.js admin tu-correo@dominio.com");
      process.exit(1);
    }
    await setAdminClaim(email);
  } else if (command === 'migrate') {
    const apply = args[1] === '--apply';
    await migrateStores(apply);
  } else {
    console.log(`
Uso:
  node set-claims.js admin <correo>        Asigna claim { admin: true } a un usuario
  node set-claims.js migrate               Muestra qué claims 'store' se asignarían basados en RTDB (dry-run)
  node set-claims.js migrate --apply       Aplica los claims 'store' a todos los promotores existentes
`);
  }
  process.exit(0);
}

run();
