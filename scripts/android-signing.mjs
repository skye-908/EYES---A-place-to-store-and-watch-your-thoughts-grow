// Prepares release signing for the generated Android project (src-tauri/gen/android).
// Run after `tauri android init`. Reads the key from environment variables, which CI
// fills from repository secrets; the key never needs to be committed.
//
//   ANDROID_KEY_BASE64   the .jks keystore file, base64-encoded
//   ANDROID_KEY_ALIAS    the key alias inside the keystore
//   ANDROID_KEY_PASSWORD the keystore / key password (same for both)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('src-tauri/gen/android');
const gradlePath = resolve(root, 'app/build.gradle.kts');

const { ANDROID_KEY_BASE64, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD } = process.env;
const missing = Object.entries({ ANDROID_KEY_BASE64, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD })
  .filter(([, v]) => !v)
  .map(([k]) => k);
if (missing.length) {
  console.error(`Missing ${missing.join(', ')}. See "Android release signing" in README.md.`);
  process.exit(1);
}
if (!existsSync(gradlePath)) {
  console.error(`${gradlePath} not found. Run "npx tauri android init" first.`);
  process.exit(1);
}

// 1. Keystore file and properties (both git-ignored inside gen/android).
const keystorePath = resolve(root, 'release.jks');
writeFileSync(keystorePath, Buffer.from(ANDROID_KEY_BASE64.replace(/\s+/g, ''), 'base64'));
const esc = (v) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
writeFileSync(
  resolve(root, 'keystore.properties'),
  `storeFile=${esc(keystorePath)}\nkeyAlias=${esc(ANDROID_KEY_ALIAS)}\npassword=${esc(ANDROID_KEY_PASSWORD)}\n`,
);

// 2. Signing config in app/build.gradle.kts.
let gradle = readFileSync(gradlePath, 'utf8');
if (!gradle.includes('signingConfigs')) {
  const signing = `    signingConfigs {
        create("release") {
            val keystoreProperties = Properties().apply {
                val f = rootProject.file("keystore.properties")
                if (f.exists()) f.inputStream().use { load(it) }
            }
            keyAlias = keystoreProperties.getProperty("keyAlias")
            keyPassword = keystoreProperties.getProperty("password")
            storePassword = keystoreProperties.getProperty("password")
            storeFile = keystoreProperties.getProperty("storeFile")?.let { file(it) }
        }
    }
`;
  const buildTypes = '    buildTypes {\n';
  const release = 'getByName("release") {\n';
  if (!gradle.includes(buildTypes) || !gradle.includes(release)) {
    console.error('Unexpected build.gradle.kts layout; signing config not added.');
    process.exit(1);
  }
  gradle = gradle.replace(buildTypes, signing + buildTypes);
  gradle = gradle.replace(release, `${release}            signingConfig = signingConfigs.getByName("release")\n`);
  if (!gradle.startsWith('import java.util.Properties')) gradle = `import java.util.Properties\n${gradle}`;
  writeFileSync(gradlePath, gradle);
}
console.log('Android release signing configured.');
