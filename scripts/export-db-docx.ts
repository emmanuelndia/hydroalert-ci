/**
 * Genere le dictionnaire de donnees au format Word a partir de la base PostgreSQL reelle
 * (tables, colonnes, types, contraintes, index, relations, enumerations, migrations appliquees),
 * croisee avec le schema Prisma (noms dans le code) et la specification OpenAPI (champs exposes).
 *
 * Sortie : docs/Dictionnaire_Donnees_HydrOAlerte_CI_v<nombre de migrations>.docx
 * Usage  : pnpm docs:db   (base locale demarree et migrations appliquees)
 *
 * Apres chaque migration : completer COLUMN_DESCRIPTIONS / TABLE_DESCRIPTIONS / CHECK_LABELS si le
 * script le demande, puis regenerer. Le script echoue tant qu'une colonne n'est pas decrite.
 */
import "dotenv/config";
import { readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { Document, HeadingLevel, Packer, type Paragraph, type Table } from "docx";
import { buildApp } from "../src/app.js";
import { bullet, heading, label, para, table, titlePage } from "./lib/docx-helpers.js";
import { describeTargetDatabase } from "./lib/target-database.js";

/* ---------- Descriptions redigees (a completer a chaque nouvelle colonne) ---------- */

const TABLE_DESCRIPTIONS: Record<string, string> = {
  zones: "Quartiers ou secteurs surveilles, avec leur contour geographique.",
  sensors: "Capteurs installes ou simules sur le terrain, et leur dernier etat connu.",
  measurements: "Mesures horodatees transmises par les capteurs. Historique conserve, jamais modifie.",
  predictions: "Resultats du calcul de risque par zone (regle provisoire, IA ou simulation). Historique conserve.",
  alerts: "Alertes d'inondation par zone, publiees ou en attente de validation. Historique conserve.",
  users: "Comptes utilisateurs, roles et demandes d'inscription agent.",
  device_tokens: "Jetons Firebase des appareils associes aux utilisateurs pour les notifications push.",
  reports: "Signalements citoyens geolocalises (route inondee, caniveau bouche, etc.).",
  report_confirmations: "Confirmations citoyennes d'un signalement (une par utilisateur).",
  sos_requests: "Demandes d'urgence SOS geolocalisees envoyees par les citoyens.",
};

/** Cle "table.colonne", ou "*.colonne" pour une description commune a toutes les tables. */
const COLUMN_DESCRIPTIONS: Record<string, string> = {
  "*.id": "Identifiant interne unique",
  "*.created_at": "Date de creation de la ligne",
  "*.updated_at": "Date de derniere modification",

  "zones.name": "Nom du quartier ou secteur",
  "zones.description": "Description libre",
  "zones.geometry": "Contour de la zone (polygone ou multipolygone, WGS 84)",
  "zones.is_active": "Zone utilisee pour les nouvelles predictions ; une zone inactive reste dans l'historique",

  "sensors.code": "Code lisible et unique du capteur (ex. CAP-COC-01)",
  "sensors.name": "Nom descriptif",
  "sensors.zone_id": "Zone a laquelle le capteur est rattache",
  "sensors.position": "Emplacement du capteur (point, WGS 84)",
  "sensors.type": "Grandeur mesuree par le capteur",
  "sensors.access_key_hash": "Empreinte de la cle d'authentification du capteur ; la cle n'est jamais stockee en clair",
  "sensors.status": "Etat de fonctionnement",
  "sensors.battery_pct": "Derniere valeur de batterie connue, en pourcentage",
  "sensors.last_communication": "Date de la derniere mesure valide recue",

  "measurements.sensor_id": "Capteur ayant transmis la mesure",
  "measurements.measured_at": "Date de la mesure fournie par le capteur",
  "measurements.water_level_cm": "Niveau d'eau en centimetres",
  "measurements.rain_mm": "Pluie en millimetres",
  "measurements.flow_rate": "Debit (unite a confirmer avec le responsable IoT)",
  "measurements.battery_pct": "Batterie au moment de la mesure, en pourcentage",
  "measurements.raw_payload": "Message d'origine recu, conserve pour le diagnostic",
  "measurements.received_at": "Date de reception par le backend",

  "predictions.zone_id": "Zone concernee",
  "predictions.risk_score": "Score de risque de 0 a 100",
  "predictions.risk_level": "Niveau deduit du score (NORMAL 0-39, VIGILANCE 40-64, DANGER 65-84, EVACUATION 85-100)",
  "predictions.probability": "Probabilite fournie par le modele, entre 0 et 1",
  "predictions.horizon_hours": "Horizon de la prediction, en heures",
  "predictions.origin": "Source du calcul",
  "predictions.model_version": "Version du modele ou de la regle utilisee",
  "predictions.input_summary": "Resume des donnees ayant servi au calcul",
  "predictions.predicted_at": "Date du calcul",

  "alerts.number": "Numero lisible de l'alerte",
  "alerts.zone_id": "Zone concernee",
  "alerts.prediction_id": "Prediction a l'origine de l'alerte ; vide pour une alerte manuelle",
  "alerts.created_by_user_id": "Utilisateur ayant cree l'alerte manuellement",
  "alerts.level": "Niveau d'alerte (NORMAL ne genere pas d'alerte)",
  "alerts.title": "Titre de l'alerte",
  "alerts.message": "Message destine aux utilisateurs",
  "alerts.status": "Etat dans le cycle de vie de l'alerte",
  "alerts.requires_validation": "L'alerte doit etre validee avant diffusion",
  "alerts.validated_by_user_id": "Utilisateur ayant valide l'alerte",
  "alerts.validated_at": "Date de validation",
  "alerts.starts_at": "Debut de l'alerte",
  "alerts.ends_at": "Fin de l'alerte, renseignee a la resolution",

  "users.full_name": "Nom complet affiche",
  "users.username": "Identifiant de connexion unique (optionnel)",
  "users.phone": "Numero de telephone unique (e-mail ou telephone obligatoire)",
  "users.email": "Adresse e-mail unique (e-mail ou telephone obligatoire)",
  "users.password_hash": "Empreinte scrypt du mot de passe ; jamais exposee",
  "users.role": "Role dans le systeme (CITOYEN, AGENT, SUPERVISEUR, ADMINISTRATEUR)",
  "users.agent_request_status": "Etat de la demande d'inscription comme agent (NONE, PENDING, APPROVED, REJECTED)",
  "users.preferred_language": "Langue preferee pour les notifications et l'interface",
  "users.is_active": "Compte actif (autorise a se connecter)",

  "device_tokens.user_id": "Utilisateur proprietaire de l'appareil",
  "device_tokens.token": "Jeton d'enregistrement Firebase Cloud Messaging (FCM)",
  "device_tokens.platform": "Plateforme de l'appareil (ANDROID, IOS, AUTRE)",
  "device_tokens.is_active": "Jeton actif pour l'envoi de notifications push",
  "device_tokens.last_seen_at": "Date de la derniere confirmation du jeton",

  "reports.user_id": "Citoyen ayant cree le signalement",
  "reports.zone_id": "Zone associee automatiquement par PostGIS (nullable si hors zone active)",
  "reports.type": "Nature du probleme signale",
  "reports.description": "Description complementaire fournie par le citoyen",
  "reports.position": "Emplacement du signalement (point, WGS 84)",
  "reports.photo_url": "Lien vers la photo associee (facultatif)",
  "reports.status": "Statut de traitement (RECU, EN_COURS, RESOLU, REJETE)",
  "reports.assigned_to_user_id": "Agent charge du traitement (nullable)",

  "report_confirmations.report_id": "Signalement confirme",
  "report_confirmations.user_id": "Utilisateur ayant confirme le signalement",

  "sos_requests.user_id": "Citoyen ayant envoye la demande SOS",
  "sos_requests.zone_id": "Zone associee automatiquement par PostGIS (nullable si hors zone active)",
  "sos_requests.position": "Position de la personne en danger (point, WGS 84)",
  "sos_requests.description": "Precision facultative sur la situation d'urgence",
  "sos_requests.status": "Statut de traitement (RECUE, EN_COURS, RESOLUE, ANNULEE)",
  "sos_requests.assigned_to_user_id": "Agent charge de l'intervention (nullable)",
};

/** Explication en francais des contraintes CHECK, par nom de contrainte. */
const CHECK_LABELS: Record<string, string> = {
  sensors_battery_pct_range: "La batterie est comprise entre 0 et 100.",
  measurements_have_value: "Une mesure contient au moins un niveau d'eau, une pluie ou un debit.",
  measurements_values_non_negative: "Les valeurs mesurees sont positives ou nulles ; la batterie est entre 0 et 100.",
  predictions_risk_score_range: "Le score de risque est compris entre 0 et 100.",
  predictions_probability_range: "La probabilite est comprise entre 0 et 1.",
  predictions_horizon_positive: "L'horizon de prediction est strictement positif.",
  alerts_dates_valid: "La date de fin est posterieure ou egale a la date de debut.",
  users_contact_check: "Un compte possede au moins une adresse e-mail ou un numero de telephone.",
};

/** Champs dont l'exposition dans l'API n'est pas un simple nom identique. */
const API_OVERRIDES: Record<string, string> = {
  "zones.geometry": "geometry (GeoJSON)",
  "sensors.position": "latitude, longitude",
  "sensors.access_key_hash": "jamais expose (secret)",
  "users.password_hash": "jamais expose (secret)",
  "reports.position": "latitude, longitude",
  "sos_requests.position": "latitude, longitude",
};

/** Entites du modele cible pas encore creees en base (voir Modele_Donnees_HydrOAlerte_CI.txt). */
const PLANNED_ENTITIES: [string, string][] = [
  ["Notification", "Historique des envois push, SMS ou simules (lot 8)"],
  ["ZoneSuivie", "Zones suivies par un utilisateur, si retenu dans le MVP"],
  ["Refuge", "Refuges et capacites, si retenu"],
  ["AuditLog", "Journal des actions sensibles (lot 11)"],
  ["ParametreAlerte", "Parametres d'alerte modifiables, facultatif"],
];

const IGNORED_TABLES = new Set(["_prisma_migrations", "spatial_ref_sys"]);

/* ---------- Lecture de la base ---------- */

type ColumnRow = { table: string; column: string; position: number; type: string; nullable: boolean; default: string | null };
type ConstraintRow = { table: string; name: string; kind: string; definition: string };
type IndexRow = { table: string; name: string; definition: string };
type EnumRow = { type: string; value: string };
type MigrationRow = { name: string; finished_at: Date | null };

async function readDatabase(prisma: PrismaClient) {
  const columns = await prisma.$queryRaw<ColumnRow[]>`
    SELECT c.relname AS "table", a.attname AS "column", a.attnum::int AS "position",
           format_type(a.atttypid, a.atttypmod) AS "type", NOT a.attnotnull AS "nullable",
           pg_get_expr(d.adbin, d.adrelid) AS "default"
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY c.relname, a.attnum`;
  const constraints = await prisma.$queryRaw<ConstraintRow[]>`
    SELECT conrelid::regclass::text AS "table", conname AS "name", contype::text AS "kind",
           pg_get_constraintdef(oid) AS "definition"
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid <> 0
    ORDER BY conname`;
  const indexes = await prisma.$queryRaw<IndexRow[]>`
    SELECT tablename AS "table", indexname AS "name", indexdef AS "definition"
    FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`;
  const enums = await prisma.$queryRaw<EnumRow[]>`
    SELECT t.typname AS "type", e.enumlabel AS "value"
    FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' ORDER BY t.typname, e.enumsortorder`;
  const migrations = await prisma.$queryRaw<MigrationRow[]>`
    SELECT migration_name AS "name", finished_at FROM _prisma_migrations
    WHERE rolled_back_at IS NULL ORDER BY started_at`;

  const keep = <T extends { table: string }>(rows: T[]) => rows.filter((r) => !IGNORED_TABLES.has(r.table));
  return {
    columns: keep(columns),
    constraints: keep(constraints),
    indexes: keep(indexes),
    enums,
    migrations,
  };
}

/** Champs exposes dans les reponses de l'API (noms de proprietes, toutes routes confondues). */
async function readApiFieldNames() {
  const app = buildApp({ logger: false, databaseCheck: async () => { } });
  await app.ready();
  const spec = app.swagger() as unknown as {
    info: { version: string };
    paths: Record<string, Record<string, { responses?: Record<string, { content?: Record<string, { schema?: unknown }> }> }>>;
  };
  await app.close();

  const names = new Set<string>();
  const visit = (schema: unknown) => {
    if (!schema || typeof schema !== "object") return;
    const s = schema as { properties?: Record<string, unknown>; items?: unknown; anyOf?: unknown[] };
    for (const [key, child] of Object.entries(s.properties ?? {})) {
      names.add(key);
      visit(child);
    }
    visit(s.items);
    s.anyOf?.forEach(visit);
  };
  for (const methods of Object.values(spec.paths)) {
    for (const op of Object.values(methods)) {
      for (const [status, response] of Object.entries(op.responses ?? {})) {
        if (status.startsWith("2")) visit(response.content?.["application/json"]?.schema);
      }
    }
  }
  return { names, apiVersion: spec.info.version };
}

/* ---------- Traduction en francais ---------- */

function describeType(raw: string, enumTypes: Set<string>) {
  const type = raw.replace(/"/g, "");
  if (enumTypes.has(type)) return `enumeration ${type}`;
  const varchar = type.match(/^character varying\((\d+)\)$/);
  if (varchar) return `texte (${varchar[1]} caracteres max)`;
  const numeric = type.match(/^numeric\((\d+),(\d+)\)$/);
  if (numeric) return `decimal (${numeric[1]} chiffres dont ${numeric[2]} apres la virgule)`;
  const geometry = type.match(/^geometry\((\w+),4326\)$/);
  if (geometry) return `geometrie ${geometry[1]} (WGS 84)`;
  const known: Record<string, string> = {
    uuid: "UUID",
    text: "texte",
    boolean: "booleen",
    smallint: "entier (-32768 a 32767)",
    integer: "entier",
    jsonb: "JSON",
    "timestamp(3) with time zone": "date et heure (UTC)",
    "timestamp(3) without time zone": "date et heure",
  };
  return known[type] ?? type;
}

function describeDefault(dbDefault: string | null, field: Prisma.DMMF.Field | undefined) {
  if (dbDefault) {
    if (dbDefault === "CURRENT_TIMESTAMP") return "date courante";
    return dbDefault.replace(/::[\w" ]+$/, "").replace(/^'(.*)'$/, "$1");
  }
  if (field?.isUpdatedAt) return "date courante (mise a jour par l'application)";
  const prismaDefault = field?.default as { name?: string } | undefined;
  if (prismaDefault?.name === "uuid") return "UUID genere par l'application";
  return "-";
}

/* ---------- Construction du document ---------- */

async function main() {
  const target = describeTargetDatabase();
  console.log(`Base lue : ${target.label}`);

  const prisma = new PrismaClient();
  let db: Awaited<ReturnType<typeof readDatabase>>;
  try {
    db = await readDatabase(prisma);
  } finally {
    await prisma.$disconnect();
  }
  const { names: apiNames, apiVersion } = await readApiFieldNames();

  // La base doit refleter toutes les migrations du depot.
  const folderMigrations = readdirSync(resolve("prisma", "migrations"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const applied = db.migrations.map((m) => m.name);
  const pending = folderMigrations.filter((name) => !applied.includes(name));
  if (pending.length > 0) {
    throw new Error(`Migrations non appliquees sur ${target.label} : ${pending.join(", ")}. Lancer pnpm db:migrate:deploy.`);
  }

  // Correspondance colonne en base -> champ Prisma.
  const prismaFields = new Map<string, Prisma.DMMF.Field>();
  for (const model of Prisma.dmmf.datamodel.models) {
    const tableName = model.dbName ?? model.name;
    for (const field of model.fields) {
      if (field.kind === "object") continue;
      prismaFields.set(`${tableName}.${field.dbName ?? field.name}`, field);
    }
  }

  const tables = [...new Set(db.columns.map((c) => c.table))].sort(
    (a, b) => Object.keys(TABLE_DESCRIPTIONS).indexOf(a) - Object.keys(TABLE_DESCRIPTIONS).indexOf(b),
  );
  const enumTypes = new Set(db.enums.map((e) => e.type));

  // Toute colonne ou table doit etre decrite : le document ne doit pas se perimer en silence.
  const missing = [
    ...tables.filter((t) => !TABLE_DESCRIPTIONS[t]).map((t) => `table ${t}`),
    ...db.columns
      .filter((c) => !COLUMN_DESCRIPTIONS[`${c.table}.${c.column}`] && !COLUMN_DESCRIPTIONS[`*.${c.column}`])
      .map((c) => `colonne ${c.table}.${c.column}`),
    ...db.constraints.filter((c) => c.kind === "c" && !CHECK_LABELS[c.name]).map((c) => `contrainte ${c.name}`),
  ];
  if (missing.length > 0) {
    throw new Error(`Descriptions manquantes dans scripts/export-db-docx.ts :\n- ${missing.join("\n- ")}`);
  }

  const version = db.migrations.length;
  const generatedAt = new Date().toLocaleDateString("fr-FR", { timeZone: "UTC" });

  const foreignKeys = db.constraints.filter((c) => c.kind === "f");
  const keyLabel = (tableName: string, column: string) => {
    const labels: string[] = [];
    for (const c of db.constraints) {
      if (c.table !== tableName) continue;
      const cols = c.definition.match(/^(?:PRIMARY KEY|UNIQUE|FOREIGN KEY) \(([^)]+)\)/)?.[1]?.split(", ") ?? [];
      if (!cols.includes(column)) continue;
      if (c.kind === "p") labels.push("cle primaire");
      if (c.kind === "u") labels.push(cols.length > 1 ? "unique (combinee)" : "unique");
      if (c.kind === "f") labels.push(`-> ${c.definition.match(/REFERENCES (\w+)/)?.[1]}`);
    }
    for (const i of db.indexes) {
      if (i.table !== tableName || !i.definition.startsWith("CREATE UNIQUE INDEX")) continue;
      if (db.constraints.some((c) => c.name === i.name)) continue;
      const cols = i.definition.match(/\(([^)]+)\)$/)?.[1]?.replace(/"/g, "").split(", ") ?? [];
      if (cols.includes(column)) labels.push(cols.length > 1 ? `unique avec ${cols.filter((x) => x !== column).join(", ")}` : "unique");
    }
    return labels.join(", ") || "-";
  };

  const apiName = (tableName: string, column: string) => {
    const override = API_OVERRIDES[`${tableName}.${column}`];
    if (override) return override;
    const field = prismaFields.get(`${tableName}.${column}`);
    if (field && apiNames.has(field.name)) return field.name;
    return "non expose";
  };

  const general = [
    heading("1. Generalites", HeadingLevel.HEADING_1),
    para(
      "Ce document decrit les tables reellement presentes dans la base PostgreSQL/PostGIS du backend. " +
      "Il est genere a partir de la base elle-meme et ne peut donc pas diverger du schema en place.",
    ),
    label("Ce document n'est pas le contrat d'interface"),
    para(
      "Les applications web et mobile, le service IA et les capteurs n'accedent jamais directement a la base. " +
      "Ils doivent suivre la documentation de l'API (pnpm docs:api), qui donne les noms et formats des champs echanges. " +
      "La colonne « Nom dans l'API » ci-dessous fait le lien entre les deux.",
    ),
    label("Conventions"),
    bullet("Noms en base en snake_case (water_level_cm) ; noms dans l'API en camelCase (waterLevelCm)."),
    bullet("Identifiants internes : UUID. Les capteurs et alertes ont en plus un code lisible."),
    bullet("Dates stockees en UTC (timestamp with time zone, precision milliseconde)."),
    bullet("Geometries PostGIS en WGS 84 (SRID 4326) : contours des zones et positions des capteurs."),
    bullet("Pas de suppression physique des mesures, predictions et alertes : les historiques sont conserves."),
    bullet("Les cles etrangeres empechent de supprimer une ligne encore referencee (ON DELETE RESTRICT)."),
    bullet(`Base decrite : ${version} migration(s) appliquee(s) ; API de reference : version ${apiVersion}.`),
  ];

  const overview = [
    heading("2. Vue d'ensemble", HeadingLevel.HEADING_1),
    table(
      ["Table", "Role", "Colonnes"],
      tables.map((t) => [t, TABLE_DESCRIPTIONS[t] ?? "", String(db.columns.filter((c) => c.table === t).length)]),
    ),
    label("Relations"),
    ...foreignKeys.map((fk) => {
      const column = fk.definition.match(/FOREIGN KEY \((\w+)\)/)?.[1];
      const ref = fk.definition.match(/REFERENCES (\w+)/)?.[1];
      const optional = db.columns.find((c) => c.table === fk.table && c.column === column)?.nullable;
      return bullet(
        `${fk.table}.${column} -> ${ref} : chaque ligne de ${fk.table} ${optional ? "peut etre" : "est"} rattachee a une ligne de ${ref}.`,
      );
    }),
  ];

  const tableSections: (Paragraph | Table)[] = [heading("3. Detail des tables", HeadingLevel.HEADING_1)];
  tables.forEach((tableName, index) => {
    tableSections.push(heading(`3.${index + 1} ${tableName}`, HeadingLevel.HEADING_2));
    tableSections.push(para(TABLE_DESCRIPTIONS[tableName] ?? ""));
    tableSections.push(
      table(
        ["Colonne", "Nom dans l'API", "Type", "Obligatoire", "Valeur par defaut", "Cle", "Description"],
        db.columns
          .filter((c) => c.table === tableName)
          .map((c) => [
            c.column,
            apiName(tableName, c.column),
            describeType(c.type, enumTypes),
            c.nullable ? "non" : "oui",
            describeDefault(c.default, prismaFields.get(`${tableName}.${c.column}`)),
            keyLabel(tableName, c.column),
            COLUMN_DESCRIPTIONS[`${tableName}.${c.column}`] ?? COLUMN_DESCRIPTIONS[`*.${c.column}`] ?? "",
          ]),
      ),
    );

    const checks = db.constraints.filter((c) => c.table === tableName && c.kind === "c");
    if (checks.length > 0) {
      tableSections.push(label("Regles de controle"));
      for (const c of checks) tableSections.push(bullet(`${CHECK_LABELS[c.name]} (${c.name})`));
    }

    const indexes = db.indexes.filter((i) => i.table === tableName && !i.name.endsWith("_pkey"));
    if (indexes.length > 0) {
      tableSections.push(label("Index"));
      for (const i of indexes) {
        const cols = i.definition.match(/\(([^)]+)\)$/)?.[1]?.replace(/"/g, "") ?? "";
        const kind = i.definition.includes("USING gist") ? "spatial (GiST)" : i.definition.startsWith("CREATE UNIQUE") ? "unique" : "recherche";
        tableSections.push(bullet(`${i.name} : ${kind} sur ${cols}`));
      }
    }
  });

  const enumsByType = new Map<string, string[]>();
  for (const e of db.enums) enumsByType.set(e.type, [...(enumsByType.get(e.type) ?? []), e.value]);
  const enumUsage = (type: string) =>
    db.columns
      .filter((c) => c.type.replace(/"/g, "") === type)
      .map((c) => `${c.table}.${c.column}`)
      .join(", ");
  const enumSection = [
    heading("4. Enumerations", HeadingLevel.HEADING_1),
    table(
      ["Type", "Valeurs possibles", "Utilise par"],
      [...enumsByType.entries()].map(([type, values]) => [type, values.join(", "), enumUsage(type)]),
    ),
  ];

  const planned = [
    heading("5. Entites prevues, pas encore en base", HeadingLevel.HEADING_1),
    para("Ces entites figurent dans le modele cible ; elles seront creees par de nouvelles migrations selon le perimetre valide."),
    table(["Entite", "Usage prevu"], PLANNED_ENTITIES),
  ];

  const history = [
    heading("6. Historique des migrations", HeadingLevel.HEADING_1),
    table(
      ["Migration", "Appliquee le"],
      db.migrations.map((m) => [
        m.name,
        m.finished_at ? m.finished_at.toISOString().replace("T", " ").slice(0, 16) + " UTC" : "en cours",
      ]),
    ),
  ];

  const doc = new Document({
    creator: "HydrO'Alerte CI - backend",
    title: `Dictionnaire de donnees v${version}`,
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [
      {
        children: [
          ...titlePage({
            title: "Dictionnaire de donnees",
            versionLine: `Version ${version} (${version} migration(s)) - generee le ${generatedAt}`,
            note: "Document genere automatiquement a partir de la base (pnpm docs:db). Ne pas modifier a la main.",
          }),
          ...general,
          ...overview,
          ...tableSections,
          ...enumSection,
          ...planned,
          ...history,
        ],
      },
    ],
  });

  const output = resolve("docs", `Dictionnaire_Donnees_HydrOAlerte_CI_v${version}.docx`);
  writeFileSync(output, await Packer.toBuffer(doc));
  console.log(`Dictionnaire genere : ${output}`);
}

await main();
