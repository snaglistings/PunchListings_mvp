import {expectedManifestHash} from '../lib/database-config.mjs';
// Read-only, no credentials or database connection.
console.log(expectedManifestHash({mode:'staging',name:'punchlistings_staging',host:'pl-staging-01.ygcv3mk.mongodb.net',instance:'pl-staging-01-v1'}));
