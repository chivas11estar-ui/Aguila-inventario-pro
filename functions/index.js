Windows PowerShell
Copyright (C) Microsoft Corporation. All rights reserved.

PS C:\Users\chiva\OneDrive\Desktop\Aguila-inventario-pro-main\functions> npm install firebase-functions@latest firebase-admin@13 --legacy-peer-deps
npm warn EBADENGINE Unsupported engine {
npm warn EBADENGINE   package: 'functions@1.1.0',
npm warn EBADENGINE   required: { node: '20' },
npm warn EBADENGINE   current: { node: 'v24.20.0', npm: '11.19.0' }
npm warn EBADENGINE }
npm warn deprecated node-domexception@1.0.0: Use your platform's native DOMException instead

added 248 packages, and audited 249 packages in 19s

48 packages are looking for funding
  run `npm fund` for details

18 vulnerabilities (1 low, 12 moderate, 4 high, 1 critical)

To address issues that do not require attention, run:
  npm audit fix

To address all issues (including breaking changes), run:
  npm audit fix --force

Run `npm audit` for details.
npm warn install-scripts 2 packages have install scripts not yet covered by allowScripts:
npm warn install-scripts   protobufjs@7.5.4 (postinstall: node scripts/postinstall)
npm warn install-scripts   @firebase/util@1.15.3 (postinstall: node ./postinstall.js)
npm warn install-scripts
npm warn install-scripts Run `npm install-scripts ls` to review, or `npm install-scripts approve <pkg>` to allow.
PS C:\Users\chiva\OneDrive\Desktop\Aguila-inventario-pro-main\functions> firebase deploy --only functions

=== Deploying to 'promosentry'...

i  deploying functions
i  functions: preparing codebase default for deployment
i  functions: ensuring required API cloudfunctions.googleapis.com is enabled...
i  functions: ensuring required API cloudbuild.googleapis.com is enabled...
i  artifactregistry: ensuring required API artifactregistry.googleapis.com is enabled...
!  functions: Runtime Node.js 20 was deprecated on 2026-04-30 and will be decommissioned on 2026-10-30, after which you will not be able to deploy without upgrading. Consider upgrading now to avoid disruption. See https://cloud.google.com/functions/docs/runtime-support for full details on the lifecycle policy
i  functions: Loading and analyzing source code for codebase default to determine what to deploy
Serving at port 8101

TypeError: functions.database.ref is not a function
    at Object.<anonymous> (C:\Users\chiva\OneDrive\Desktop\Aguila-inventario-pro-main\functions\index.js:39:4)
    at Module._compile (node:internal/modules/cjs/loader:1929:14)
    at Object..js (node:internal/modules/cjs/loader:2060:10)
    at Module.load (node:internal/modules/cjs/loader:1651:32)
    at Module._load (node:internal/modules/cjs/loader:1443:12)
    at wrapModuleLoad (node:internal/modules/cjs/loader:261:19)
    at Module.require (node:internal/modules/cjs/loader:1674:12)
    at require (node:internal/modules/helpers:157:16)
    at loadModule (C:\Users\chiva\OneDrive\Desktop\Aguila-inventario-pro-main\functions\node_modules\firebase-functions\lib\runtime\loader.js:19:10)
    at Object.loadStack (C:\Users\chiva\OneDrive\Desktop\Aguila-inventario-pro-main\functions\node_modules\firebase-functions\lib\runtime\loader.js:118:20)


Error: Functions codebase could not be analyzed successfully. It may have a syntax or runtime error
PS C:\Users\chiva\OneDrive\Desktop\Aguila-inventario-pro-main\functions>
