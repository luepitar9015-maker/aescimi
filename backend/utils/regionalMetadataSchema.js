/**
 * Esquema Oficial de Metadatos TRD v11 — DIRECCIÓN REGIONAL SANTANDER (Código 68)
 * Fuente: Esquema de Metadatos.xlsx (Hoja DIRECCION REGIONAL, filas 2–190)
 * Dependencias cubiertas: 68.1010, 68.1020, 68.1023, 68.1040, 68.1050, 68.1060, 68.1080 (+ alias 68.681040)
 */

const HIER_SUB_DEFAULT = JSON.stringify([
    { id: '1', type: 'dep_conc', label: 'Código Dependencia (Concatenada)' },
    { id: '2', type: 'sub_conc', label: 'Código Subserie (Concatenada)' },
    { id: '3', type: 'meta_1', label: 'Valor 1' },
]);

const REGIONAL_METADATA_CATALOG = {
  "68.1010-01.01": {
    "series_code": "68.1010-01",
    "series_name": "ACCIONES CONSTITUCIONALES",
    "subseries_code": "68.1010-01.01",
    "subseries_name": "ACCIONES DE CUMPLIMIENTO",
    "values": [
      "NUMERO DEL PROCESO",
      "JUZGADO",
      "APELLIDOS NOMBRES O RAZON SOCIAL ACCIONANTE"
    ]
  },
  "68.1010-01.02": {
    "series_code": "68.1010-01",
    "series_name": "ACCIONES CONSTITUCIONALES",
    "subseries_code": "68.1010-01.02",
    "subseries_name": "ACCIONES DE GRUPO",
    "values": [
      "NUMERO DEL PROCESO",
      "JUZGADO",
      "APELLIDOS NOMBRES O RAZON SOCIAL ACCIONANTE"
    ]
  },
  "68.1010-01.03": {
    "series_code": "68.1010-01",
    "series_name": "ACCIONES CONSTITUCIONALES",
    "subseries_code": "68.1010-01.03",
    "subseries_name": "ACCIONES DE TUTELA",
    "values": [
      "NUMERO DEL PROCESO",
      "JUZGADO",
      "TIPO DE DOCUMENTO DE IDENTIFICACION DEL ACCIONANTE",
      "NUMERO DE IDENTIFICACION DEL ACCIONANTE",
      "APELLIDOS NOMBRES O RAZON SOCIAL ACCIONANTE"
    ]
  },
  "68.1010-02.10": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.10",
    "subseries_name": "ACTAS DE COMITE DE CONTRATACION",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-02.11": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.11",
    "subseries_name": "ACTAS DE COMITE DE CONVENIOS",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-02.17": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.17",
    "subseries_name": "ACTAS DE COMITE DIRECTIVO REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-02.34": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.34",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE NORMALIZACION DE CARTERA",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-02.41": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.41",
    "subseries_name": "ACTAS DE CONSEJO DIRECTIVO REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-02.50": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.50",
    "subseries_name": "ACTAS DE SUBCOMITE REGIONAL DE COORDINACION DE CONTROL INTERNO",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-02.51": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.51",
    "subseries_name": "ACTAS DE SUBCOMITE REGIONAL INSTITUCIONAL DE GESTION Y DESEMPEÑO",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-02.53": {
    "series_code": "68.1010-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1010-02.53",
    "subseries_name": "ACTAS DE REUNIONES CON ORGANIZACIONES SINDICALES",
    "values": [
      "NOMBRE DEL SINDICATO",
      "AÑO"
    ]
  },
  "68.1010-03.02": {
    "series_code": "68.1010-03",
    "series_name": "ACTOS ADMINISTRATIVOS",
    "subseries_code": "68.1010-03.02",
    "subseries_name": "RESOLUCIONES",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-10.02": {
    "series_code": "68.1010-10",
    "series_name": "CIRCULARES",
    "subseries_code": "68.1010-10.02",
    "subseries_name": "CIRCULARES INFORMATIVAS",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-19": {
    "series_code": "68.1010-19",
    "series_name": "CONCILIACIONES PREJUDICIALES",
    "subseries_code": "",
    "subseries_name": "CONCILIACIONES PREJUDICIALES",
    "values": [
      "NUMERO DE PROCESO",
      "AÑO"
    ]
  },
  "68.1010-22.01": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.01",
    "subseries_name": "CONTRATOS DE ADHESION",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.02": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.02",
    "subseries_name": "CONTRATOS DE ARRENDAMIENTO",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.03": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.03",
    "subseries_name": "CONTRATOS DE COMODATO",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.04": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.04",
    "subseries_name": "CONTRATOS DE COMPRAVENTA",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.05": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.05",
    "subseries_name": "CONTRATOS DE CONSULTORIA",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.06": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.06",
    "subseries_name": "CONTRATOS DE FIDUCIA",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.07": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.07",
    "subseries_name": "CONTRATOS DE INTERVENTORIA",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.08": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.08",
    "subseries_name": "CONTRATOS DE LICENCIAMIENTO",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.09": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.09",
    "subseries_name": "CONTRATOS DE PRESTACION DE SERVICIOS",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.10": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.10",
    "subseries_name": "CONTRATOS DE PRESTACION DE SERVICIOS PERSONALES",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.11": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.11",
    "subseries_name": "CONTRATOS DE OBRA",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.12": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.12",
    "subseries_name": "CONTRATOS DE SEGUROS",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-22.13": {
    "series_code": "68.1010-22",
    "series_name": "CONTRATOS",
    "subseries_code": "68.1010-22.13",
    "subseries_name": "CONTRATOS DE SUMINISTROS",
    "values": [
      "NUMERO DEL CONTRATO",
      "AÑO",
      "MODALIDAD",
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.01": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.01",
    "subseries_name": "CONVENIOS DE AMPLIACION DE COBERTURA",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.02": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.02",
    "subseries_name": "CONVENIOS DE ASOCIACION",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.03": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.03",
    "subseries_name": "CONVENIOS DE COOPERACION ESPECIAL",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.04": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.04",
    "subseries_name": "CONVENIOS DE COOPERACION INTERNACIONAL",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.05": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.05",
    "subseries_name": "CONVENIOS DE COOPERACION NACIONAL",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.06": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.06",
    "subseries_name": "CONVENIOS DERIVADOS DE COOPERACION INTERNACIONAL",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.07": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.07",
    "subseries_name": "CONVENIOS INTERADMINISTRATIVOS",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-25.08": {
    "series_code": "68.1010-25",
    "series_name": "CONVENIOS",
    "subseries_code": "68.1010-25.08",
    "subseries_name": "CONVENIOS MARCO DE COOPERACION INTERNACIONAL",
    "values": [
      "NUMERO DE CONVENIO",
      "AÑO",
      "APELLIDOS NOMBRE Y/O RAZON SOCIAL",
      "NO. IDENTIFICACION / NO. IDENTIFICACION TRIBUTARIA"
    ]
  },
  "68.1010-27": {
    "series_code": "68.1010-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD"
    ]
  },
  "68.1010-42.01": {
    "series_code": "68.1010-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1010-42.01",
    "subseries_name": "INFORMES A ENTES DE CONTROL",
    "values": [
      "ORGANISMO DE CONTROL",
      "AÑO"
    ]
  },
  "68.1010-42.02": {
    "series_code": "68.1010-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1010-42.02",
    "subseries_name": "INFORMES A ENTIDADES DEL ESTADO",
    "values": [
      "ENTIDAD DEL ESTADO",
      "AÑO"
    ]
  },
  "68.1010-42.31": {
    "series_code": "68.1010-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1010-42.31",
    "subseries_name": "INFORMES DE GESTION ANUAL REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1010-52": {
    "series_code": "68.1010-52",
    "series_name": "ORDENES DE COMPRA",
    "subseries_code": "",
    "subseries_name": "ORDENES DE COMPRA",
    "values": [
      "NUMERO DE ORDEN",
      "AÑO",
      "NUMERO DE IDENTIFICACION",
      "NOMBRE O RAZON SOCIAL"
    ]
  },
  "68.1010-63": {
    "series_code": "68.1010-63",
    "series_name": "PROCESOS CONCURSALES",
    "subseries_code": "",
    "subseries_name": "PROCESOS CONCURSALES",
    "values": [
      "NUMERO DE PROCESO",
      "AÑO"
    ]
  },
  "68.1010-64": {
    "series_code": "68.1010-64",
    "series_name": "PROCESOS CONTRACTUALES DECLARADOS DESIERTOS",
    "subseries_code": "",
    "subseries_name": "PROCESOS CONTRACTUALES DECLARADOS DESIERTOS",
    "values": [
      "NUMERO DE PROCESO",
      "AÑO"
    ]
  },
  "68.1010-65": {
    "series_code": "68.1010-65",
    "series_name": "PROCESOS CONTRACTUALES REVOCADOS",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "NUMERO DE PROCESO",
      "AÑO"
    ]
  },
  "68.1010-68": {
    "series_code": "68.1010-68",
    "series_name": "PROCESOS DE COBROS COACTIVOS",
    "subseries_code": "",
    "subseries_name": "PROCESOS DE COBROS COACTIVOS",
    "values": [
      "NO. PROCESO",
      "AÑO",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS NOMBRE/O RAZON SOCIAL",
      "TIPO DE CUADERNILLO"
    ]
  },
  "68.1010-79": {
    "series_code": "68.1010-79",
    "series_name": "PROCESOS DE RESPONSABILIDAD FISCAL",
    "subseries_code": "",
    "subseries_name": "PROCESOS DE RESPONSABILIDAD FISCAL",
    "values": [
      "NUMERO DE PROCESO",
      "AÑO"
    ]
  },
  "68.1010-83": {
    "series_code": "68.1010-83",
    "series_name": "PROCESOS JUDICIALES",
    "subseries_code": "",
    "subseries_name": "PROCESOS JUDICIALES",
    "values": [
      "NO.PROCESO",
      "AÑO",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS NOMBRE O RAZON SOCIAL"
    ]
  },
  "68.1020-02.04": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.04",
    "subseries_name": "ACTAS DE COMISION REGIONAL DE PERSONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.07": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.07",
    "subseries_name": "ACTAS DE COMITE CONVENCIONAL REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.28": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.28",
    "subseries_name": "ACTAS DE COMITE PARITARIO DE SEGURIDAD Y SALUD EN EL TRABAJO-COPASST REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.31": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.31",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE BIENESTAR SOCIAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.32": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.32",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE CONVIVENCIA LABORAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.33": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.33",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE INCENTIVOS",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.35": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.35",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE SEGURIDAD VIAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.36": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.36",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE VIVIENDA",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.37": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.37",
    "subseries_name": "ACTAS DE COMITE REGIONAL SISTEMA SALARIAL DE EVALUACION POR MERITOS INSTRUCTORES - SSEMI",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.43": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.43",
    "subseries_name": "ACTAS DE LA JUNTA ADMINISTRADORA REGIONAL DEL SERVICIO MEDICO ASISTENCIAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.44": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.44",
    "subseries_name": "ACTAS DE ELIMINACION DE DOCUMENTOS",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-02.47": {
    "series_code": "68.1020-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1020-02.47",
    "subseries_name": "ACTAS DE LA JUNTA ADMINISTRADORA REGIONAL DEL SERVICIO MEDICO ASISTENCIAL - SMA",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-13": {
    "series_code": "68.1020-13",
    "series_name": "COMPROBANTES DE APORTES AL SISTEMA DE SEGURIDAD SOCIAL",
    "subseries_code": "",
    "subseries_name": "COMPROBANTES DE APORTES AL SISTEMA DE SEGURIDAD SOCIAL",
    "values": [
      "MES",
      "AÑO"
    ]
  },
  "68.1020-20.02": {
    "series_code": "68.1020-20",
    "series_name": "CONSECUTIVOS DE ACTOS ADMINISTRATIVOS",
    "subseries_code": "68.1020-20.02",
    "subseries_name": "INDICES CONSECUTIVOS DE ACTOS ADMINISTRATIVOS RESOLUCIONES",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-20.03": {
    "series_code": "68.1020-20",
    "series_name": "CONSECUTIVOS DE ACTOS ADMINISTRATIVOS",
    "subseries_code": "68.1020-20.03",
    "subseries_name": "INDICES CONSECUTIVOS DE CIRCULARES",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-21.01": {
    "series_code": "68.1020-21",
    "series_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES",
    "subseries_code": "68.1020-21.01",
    "subseries_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES ENVIADAS",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-21.02": {
    "series_code": "68.1020-21",
    "series_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES",
    "subseries_code": "68.1020-21.02",
    "subseries_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES RECIBIDAS",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-23": {
    "series_code": "68.1020-23",
    "series_name": "CONTRATOS DE APRENDIZAJE",
    "subseries_code": "",
    "subseries_name": "CONTRATOS DE APRENDIZAJE",
    "values": [
      "NUMERO DE CONTRATO",
      "AÑO",
      "APELLIDOS NOMBRES",
      "TIPO DE DOCUMENTO",
      "NUMERO DE DOCUMENTO",
      "COD. REGIONAL O COD.CENTRO"
    ]
  },
  "68.1020-27": {
    "series_code": "68.1020-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD"
    ]
  },
  "68.1020-32": {
    "series_code": "68.1020-32",
    "series_name": "HISTORIALES DE AFILIACIONES AL SERVICIO MEDICO ASISTENCIAL -SMA",
    "subseries_code": "",
    "subseries_name": "HISTORIALES DE AFILIACIONES AL SERVICIO MEDICO ASISTENCIAL -SMA",
    "values": [
      "APELLIDOS Y NOMBRE",
      "NUMERO DE IDENTIFICACION",
      "AÑO"
    ]
  },
  "68.1020-35": {
    "series_code": "68.1020-35",
    "series_name": "HISTORIALES DE CREDITOS HIPOTECARIOS FONDO NACIONAL DE VIVIENDA SENA",
    "subseries_code": "",
    "subseries_name": "HISTORIALES DE CREDITOS HIPOTECARIOS FONDO NACIONAL DE VIVIENDA SENA",
    "values": [
      "AÑO",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRES",
      "TIPO DE VINCULACION"
    ]
  },
  "68.1020-38": {
    "series_code": "68.1020-38",
    "series_name": "HISTORIAS CLINICAS MEDICAS",
    "subseries_code": "",
    "subseries_name": "HISTORIAS CLINICAS MEDICAS",
    "values": [
      "APELLIDOS Y NOMBRE",
      "NUMERO DE IDENTIFICACION",
      "AÑO"
    ]
  },
  "68.1020-39": {
    "series_code": "68.1020-39",
    "series_name": "HISTORIAS CLINICAS OCUPACIONALES",
    "subseries_code": "",
    "subseries_name": "HISTORIAS CLINICAS OCUPACIONALES",
    "values": [
      "TIPO DE VINCULACION",
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS NOMBRES"
    ]
  },
  "68.1020-40": {
    "series_code": "68.1020-40",
    "series_name": "HISTORIAS LABORALES",
    "subseries_code": "",
    "subseries_name": "HISTORIAS LABORALES",
    "values": [
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS NOMBRE",
      "TIPO DE VINCULACION"
    ]
  },
  "68.1020-42.27": {
    "series_code": "68.1020-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1020-42.27",
    "subseries_name": "INFORME DE EXCEDENTES DE CARTERA DEL SERVICIO MEDICO REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-42.29": {
    "series_code": "68.1020-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1020-42.29",
    "subseries_name": "INFORMES DE GESTION",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-43.03": {
    "series_code": "68.1020-43",
    "series_name": "INSTRUMENTOS ARCHIVISTICOS",
    "subseries_code": "68.1020-43.03",
    "subseries_name": "INVENTARIOS DOCUMENTALES DE ARCHIVO CENTRAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-43.04": {
    "series_code": "68.1020-43",
    "series_name": "INSTRUMENTOS ARCHIVISTICOS",
    "subseries_code": "68.1020-43.04",
    "subseries_name": "INVENTARIOS DOCUMENTALES DE ARCHIVO DE HISTORICO",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-44.01": {
    "series_code": "68.1020-44",
    "series_name": "INSTRUMENTOS DE CONTROL",
    "subseries_code": "68.1020-44.01",
    "subseries_name": "INSTRUMENTOS DE CONTROL DE ENTREGA DE COMUNICACIONES OFICIALES",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-50": {
    "series_code": "68.1020-50",
    "series_name": "NOMINA",
    "subseries_code": "",
    "subseries_name": "NOMINA",
    "values": [
      "MES",
      "AÑO"
    ]
  },
  "68.1020-53.11": {
    "series_code": "68.1020-53",
    "series_name": "PLANES",
    "subseries_code": "68.1020-53.11",
    "subseries_name": "PLANES DE BIENESTAR REGIONAL AL FUNCIONARIO",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-53.13": {
    "series_code": "68.1020-53",
    "series_name": "PLANES",
    "subseries_code": "68.1020-53.13",
    "subseries_name": "PLANES DE CAPACITACION INSTITUCIONAL - PIC REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-53.15": {
    "series_code": "68.1020-53",
    "series_name": "PLANES",
    "subseries_code": "68.1020-53.15",
    "subseries_name": "PLANES DE CAPACITACIONES DE SEGURIDAD Y SALUD EN EL TRABAJO",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-53.23": {
    "series_code": "68.1020-53",
    "series_name": "PLANES",
    "subseries_code": "68.1020-53.23",
    "subseries_name": "PLANES DE PREVENCION PREPARACION Y RESPUESTA ANTE EMERGENCIAS",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-53.26": {
    "series_code": "68.1020-53",
    "series_name": "PLANES",
    "subseries_code": "68.1020-53.26",
    "subseries_name": "PLANES DE SANEAMIENTO AMBIENTAL REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-53.29": {
    "series_code": "68.1020-53",
    "series_name": "PLANES",
    "subseries_code": "68.1020-53.29",
    "subseries_name": "PLANES DE TRANSFERENCIAS DOCUMENTALES PRIMARIAS",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-53.33": {
    "series_code": "68.1020-53",
    "series_name": "PLANES",
    "subseries_code": "68.1020-53.33",
    "subseries_name": "PLANES ESTRATEGICO DE SEGURIDAD VIAL REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-55": {
    "series_code": "68.1020-55",
    "series_name": "PROCESOS DE DEVOLUCION DE AHORROS DE AFILIADOS AL FONDO NACIONAL DE VIVIENDA DEL SENA",
    "subseries_code": "",
    "subseries_name": "PROCESOS DE DEVOLUCION DE AHORROS DE AFILIADOS AL FONDO NACIONAL DE VIVIENDA DEL SENA",
    "values": [
      "AÑO",
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRES"
    ]
  },
  "68.1020-58": {
    "series_code": "68.1020-58",
    "series_name": "PROCESO DE PRESTAMOS SOBRE AHORROS FONDO NACIONAL DE VIVIENDA DEL SENA",
    "subseries_code": "",
    "subseries_name": "PROCESO DE PRESTAMOS SOBRE AHORROS FONDO NACIONAL DE VIVIENDA DEL SENA",
    "values": [
      "AÑO",
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRES"
    ]
  },
  "68.1020-75": {
    "series_code": "68.1020-75",
    "series_name": "PROCESOS DE ELECCION DE REPRESENTANTES DE LA COMISION DEL COPASST",
    "subseries_code": "",
    "subseries_name": "PROCESOS DE ELECCION DE REPRESENTANTES DE LA COMISION DEL COPASST",
    "values": [
      "AÑO DE LA ELECCIÓN DEL COPASST"
    ]
  },
  "68.1020-76": {
    "series_code": "68.1020-76",
    "series_name": "PROCESOS DE ELECCION DE REPRESENTANTES DEL COMITE DE CONVENCIA LABORAL REGIONAL",
    "subseries_code": "",
    "subseries_name": "PROCESOS DE ELECCION DE REPRESENTANTES DEL COMITE DE CONVENCIA LABORAL REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-80.01": {
    "series_code": "68.1020-80",
    "series_name": "PROCESOS RETIROS DE CESANTIAS",
    "subseries_code": "68.1020-80.01",
    "subseries_name": "PROCESOS DE RETIRO CESANTIAS FONDO NACIONAL DE AHORRO-FNA",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-80.02": {
    "series_code": "68.1020-80",
    "series_name": "PROCESOS RETIROS DE CESANTIAS",
    "subseries_code": "68.1020-80.02",
    "subseries_name": "PROCESOS DE RETIRO DE CESANTIAS -SENA",
    "values": [
      "AÑO"
    ]
  },
  "68.1020-84": {
    "series_code": "68.1020-84",
    "series_name": "PROCESOS JUDICIALES LIQUIDACION SENTENCIAS",
    "subseries_code": "",
    "subseries_name": "PROCESOS JUDICIALES LIQUIDACION SENTENCIAS",
    "values": [
      "NUMERO DEL PROCESO JUDICIAL",
      "TIPO DE IDENTIFICACION DEL BENEFICIARIO",
      "NUMERO DE IDENTIFICACION DEL BENEFICIARIO",
      "APELLIDOS NOMBRES O RAZON SOCIAL DEL BENEFICIARIO"
    ]
  },
  "68.1020-85.14": {
    "series_code": "68.1020-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1020-85.14",
    "subseries_name": "PROGRAMAS DE ELEMENTOS DE PROTECCION PERSONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-85.19": {
    "series_code": "68.1020-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1020-85.19",
    "subseries_name": "PROGRAMAS DE INOCUIDAD ALIMENTARIA",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-85.21": {
    "series_code": "68.1020-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1020-85.21",
    "subseries_name": "PROGRAMAS DE INSPECCIONES PLANEADAS A SITIOS DE TRABAJO REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-85.23": {
    "series_code": "68.1020-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1020-85.23",
    "subseries_name": "PROGRAMA DE RIESGO QUIMICO REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-85.25": {
    "series_code": "68.1020-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1020-85.25",
    "subseries_name": "PROGRAMAS DE TAREAS CRITICAS REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-85.27": {
    "series_code": "68.1020-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1020-85.27",
    "subseries_name": "PROGRAMAS DE VIGILANCIAS EPIDEMIOLOGICAS REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1020-85.29": {
    "series_code": "68.1020-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1020-85.29",
    "subseries_name": "PROGRAMAS GENERALES DE ESTIMULOS REGIONAL",
    "values": [
      "NO. CONVOCATORIA",
      "TIPO DE IDENTIFICACION",
      "NO. DE IDENTIFICACION",
      "APELLIDOS NOMBRES",
      "UNIVERSIDAD",
      "NIVEL DE FORMACION",
      "PROGRAMA"
    ]
  },
  "68.1020-90": {
    "series_code": "68.1020-90",
    "series_name": "REGISTROS Y CONTROLES DE CONSULTAS Y PRESTAMOS DE DOCUMENTOS",
    "subseries_code": "",
    "subseries_name": "REGISTROS Y CONTROLES DE CONSULTAS Y PRESTAMOS DE DOCUMENTOS",
    "values": [
      "AÑO"
    ]
  },
  "68.1023-02.47": {
    "series_code": "68.1023-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1023-02.47",
    "subseries_name": "ACTAS DE LA JUNTA ADMINISTRADORA REGIONAL DEL SERVICIO MEDICO ASISTENCIAL - SMA",
    "values": [
      "AÑO"
    ]
  },
  "68.1023-27": {
    "series_code": "68.1023-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD"
    ]
  },
  "68.1023-32": {
    "series_code": "68.1023-32",
    "series_name": "HISTORIALES DE AFILIACIONES AL SERVICIO MEDICO ASISTENCIAL -SMA",
    "subseries_code": "",
    "subseries_name": "HISTORIALES DE AFILIACIONES AL SERVICIO MEDICO ASISTENCIAL -SMA",
    "values": [
      "AÑO",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRE"
    ]
  },
  "68.1023-38": {
    "series_code": "68.1023-38",
    "series_name": "HISTORIAS CLIINICAS MEDICAS",
    "subseries_code": "",
    "subseries_name": "HISTORIAS CLIINICAS MEDICAS",
    "values": [
      "AÑO",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRE"
    ]
  },
  "68.1023-42.27": {
    "series_code": "68.1023-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1023-42.27",
    "subseries_name": "INFORME DE EXCEDENTES DE CARTERA DEL SERVICIO MEDICO REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.04": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.04",
    "subseries_name": "ACTAS DE COMISION REGIONAL DE PERSONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.07": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.07",
    "subseries_name": "ACTAS DE COMITE CONVENCIONAL REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.08": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.08",
    "subseries_name": "ACTAS DE COMITE DE BAJA DE BIENES",
    "values": [
      "COD. REGIONAL O CENTRO",
      "AÑO"
    ]
  },
  "68.1040-02.28": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.28",
    "subseries_name": "ACTAS DE COMITE PARITARIO DE SEGURIDAD Y SALUD EN EL TRABAJO-COPASST REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.31": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.31",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE BIENESTAR SOCIAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.32": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.32",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE CONVIVENCIA LABORAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.33": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.33",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE INCENTIVOS",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.35": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.35",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE SEGURIDAD VIAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.36": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.36",
    "subseries_name": "ACTAS DE COMITE REGIONAL DE VIVIENDA",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.37": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.37",
    "subseries_name": "ACTAS DE COMITE REGIONAL SISTEMA SALARIAL DE EVALUACION POR MERITOS INSTRUCTORES - SSEMI",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.44": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.44",
    "subseries_name": "ACTAS DE ELIMINACION DE DOCUMENTOS",
    "values": [
      "NUMERO DE ACTA",
      "AÑO"
    ]
  },
  "68.1040-02.47": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.47",
    "subseries_name": "ACTAS DE LA JUNTA ADMINISTRADORA REGIONAL DEL SERVICIO MEDICO ASISTENCIAL - SMA",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-02.49": {
    "series_code": "68.1040-02",
    "series_name": "ACTAS",
    "subseries_code": "68.1040-02.49",
    "subseries_name": "ACTAS DE SUBCOMITE DE DEPURACION CONTABLE",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-06": {
    "series_code": "68.1040-06",
    "series_name": "ASIENTOS DIARIOS DE INFORMACION PRESUPUESTAL",
    "subseries_code": "",
    "subseries_name": "ASIENTOS DIARIOS DE INFORMACION  PRESUPUESTAL",
    "values": [
      "DIA MES AÑO",
      "COD REGIONAL O COD CENTRO"
    ]
  },
  "68.1040-09": {
    "series_code": "68.1040-09",
    "series_name": "BOLETINES DIARIOS DE TESORERIA",
    "subseries_code": "",
    "subseries_name": "BOLETINES DIARIOS DE TESORERIA",
    "values": [
      "FECHA DE PRODUCCION DIA MES AÑO",
      "COD REGIONAL O COD CENTRO"
    ]
  },
  "68.1040-13": {
    "series_code": "68.1040-13",
    "series_name": "COMPROBANTES DE APORTES AL SISTEMA DE SEGURIDAD SOCIAL",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "MES",
      "AÑO"
    ]
  },
  "68.1040-14.01": {
    "series_code": "68.1040-14",
    "series_name": "COMPROBANTES DE ALMACEN",
    "subseries_code": "68.1040-14.01",
    "subseries_name": "COMPROBANTES DE INGRESO DE BIENES DE ALMACEN",
    "values": [
      "COD. REGIONAL O CENTRO",
      "AÑO"
    ]
  },
  "68.1040-14.02": {
    "series_code": "68.1040-14",
    "series_name": "COMPROBANTES DE ALMACEN",
    "subseries_code": "68.1040-14.02",
    "subseries_name": "COMPROBANTES DE REINTEGRO DE BIENES",
    "values": [
      "ESTA SERIE SE DEBE CONFORMAR EN PAPEL"
    ]
  },
  "68.1040-14.03": {
    "series_code": "68.1040-14",
    "series_name": "COMPROBANTES DE ALMACEN",
    "subseries_code": "68.1040-14.03",
    "subseries_name": "COMPROBANTES DE SALIDA DE BIENES",
    "values": [
      "ESTA SERIE SE DEBE CONFORMAR EN PAPEL"
    ]
  },
  "68.1040-14.04": {
    "series_code": "68.1040-14",
    "series_name": "COMPROBANTES DE ALMACEN",
    "subseries_code": "68.1040-14.04",
    "subseries_name": "COMPROBANTES DE TRANSACCIONES DE BAJA DE BIENES POR CUENTAS DE RESPONSABILIDAD",
    "values": [
      "COD. REGIONAL O CENTRO",
      "AÑO"
    ]
  },
  "68.1040-14.05": {
    "series_code": "68.1040-14",
    "series_name": "COMPROBANTES DE ALMACEN",
    "subseries_code": "68.1040-14.05",
    "subseries_name": "COMPROBANTES DE TRASPASOS ENTRE CUENTADANTES",
    "values": [
      "ESTA SERIE SE DEBE CONFORMAR EN PAPEL"
    ]
  },
  "68.1040-20.02": {
    "series_code": "68.1040-20",
    "series_name": "CONSECUTIVOS DE ACTOS ADMINISTRATIVOS",
    "subseries_code": "68.1040-20.02",
    "subseries_name": "INDICES CONSECUTIVOS DE ACTOS ADMINISTRATIVOS RESOLUCIONES",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-20.03": {
    "series_code": "68.1040-20",
    "series_name": "CONSECUTIVOS DE ACTOS ADMINISTRATIVOS",
    "subseries_code": "68.1040-20.03",
    "subseries_name": "INDICES CONSECUTIVOS DE CIRCULARES",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-21.01": {
    "series_code": "68.1040-21",
    "series_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES",
    "subseries_code": "68.1040-21.01",
    "subseries_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES ENVIADAS",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-21.02": {
    "series_code": "68.1040-21",
    "series_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES",
    "subseries_code": "68.1040-21.02",
    "subseries_name": "CONSECUTIVOS DE COMUNICACIONES OFICIALES RECIBIDAS",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-23": {
    "series_code": "68.1040-23",
    "series_name": "CONTRATOS DE APRENDIZAJE",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "NUMERO DE CONTRATO",
      "AÑO",
      "APELLIDOS NOMBRES",
      "TIPO DE DOCUMENTO",
      "NUMERO DE DOCUMENTO",
      "COD. REGIONAL O COD. CENTRO"
    ]
  },
  "68.1040-27": {
    "series_code": "68.1040-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD",
      "CÓDIGO DE CENTRO DE COSTOS"
    ]
  },
  "68.1040-32": {
    "series_code": "68.1040-32",
    "series_name": "HISTORIALES DE AFILIACIONES AL SERVICIO MEDICO ASISTENCIAL - SMA",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRE",
      "NUMERO DE IDENTIFICACION",
      "AÑO"
    ]
  },
  "68.1040-35": {
    "series_code": "68.1040-35",
    "series_name": "HISTORIALES DE CREDITOS HIPOTECARIOS FONDO NACIONAL DE VIVIENDA SENA",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "AÑO",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRES",
      "TIPO DE VINCULACION"
    ]
  },
  "68.1040-36": {
    "series_code": "68.1040-36",
    "series_name": "HISTORIALES DE VEHICULOS",
    "subseries_code": "",
    "subseries_name": "HISTORIALES DE VEHICULOS",
    "values": [
      "CLASIFICACION DEL VEHICULO",
      "COD. REGIONAL O CENTRO ADMINISTRADOR DEL VEHICULO",
      "NUMERO DE PLACA",
      "MODELO",
      "CÓDIGO DE CENTRO DE COSTOS"
    ]
  },
  "68.1040-38": {
    "series_code": "68.1040-38",
    "series_name": "HISTORIAS CLINICAS MEDICAS",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRE",
      "NUMERO DE IDENTIFICACION",
      "AÑO"
    ]
  },
  "68.1040-39": {
    "series_code": "68.1040-39",
    "series_name": "HISTORIAS CLINICAS OCUPACIONALES",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "TIPO DE VINCULACION",
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS NOMBRES"
    ]
  },
  "68.1040-40": {
    "series_code": "68.1040-40",
    "series_name": "HISTORIAS LABORALES",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS NOMBRE",
      "TIPO DE VINCULACION"
    ]
  },
  "68.1040-42.15": {
    "series_code": "68.1040-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1040-42.15",
    "subseries_name": "INFORMES DE CARTERA DE VIVIENDA Y AHORRO",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-42.27": {
    "series_code": "68.1040-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1040-42.27",
    "subseries_name": "INFORME DE EXCEDENTES DE CARTERA DEL SERVICIO MEDICO REGIONAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-42.29": {
    "series_code": "68.1040-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1040-42.29",
    "subseries_name": "INFORMES DE GESTION",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-42.34": {
    "series_code": "68.1040-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1040-42.34",
    "subseries_name": "INFORMES DE GESTION DEL SUBCOMITE DE DEPURACION CONTABLE",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-42.39": {
    "series_code": "68.1040-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1040-42.39",
    "subseries_name": "INFORMES DE LEGALIZACION DE VIATICOS Y GASTOS DE VIAJE",
    "values": [
      "COD. REGIONAL O CENTRO",
      "AÑO"
    ]
  },
  "68.1040-43.03": {
    "series_code": "68.1040-43",
    "series_name": "INSTRUMENTOS ARCHIVISTICOS",
    "subseries_code": "68.1040-43.03",
    "subseries_name": "INVENTARIOS DOCUMENTALES DE ARCHIVO CENTRAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-43.04": {
    "series_code": "68.1040-43",
    "series_name": "INSTRUMENTOS ARCHIVISTICOS",
    "subseries_code": "68.1040-43.04",
    "subseries_name": "INVENTARIOS DOCUMENTALES DE ARCHIVO DE HISTORICO",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-44.01": {
    "series_code": "68.1040-44",
    "series_name": "INSTRUMENTOS DE CONTROL",
    "subseries_code": "68.1040-44.01",
    "subseries_name": "INSTRUMENTOS DE CONTROL DE ENTREGA DE COMUNICACIONES OFICIALES",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-46.01": {
    "series_code": "68.1040-46",
    "series_name": "INVENTARIOS TOMA FISICA DE BIENES",
    "subseries_code": "68.1040-46.01",
    "subseries_name": "INVENTARIO TOMA FISICA DE BIENES AL SERVICIO",
    "values": [
      "COD. REGIONAL O CENTRO",
      "AÑO"
    ]
  },
  "68.1040-46.02": {
    "series_code": "68.1040-46",
    "series_name": "INVENTARIOS TOMA FISICA DE BIENES",
    "subseries_code": "68.1040-46.02",
    "subseries_name": "INVENTARIOS TOMA FISICA BIENES EN ALMACEN",
    "values": [
      "COD. REGIONAL O CENTRO",
      "AÑO"
    ]
  },
  "68.1040-50": {
    "series_code": "68.1040-50",
    "series_name": "NOMINA",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "MES",
      "AÑO"
    ]
  },
  "68.1040-53.11": {
    "series_code": "68.1040-53",
    "series_name": "PLANES",
    "subseries_code": "68.1040-53.11",
    "subseries_name": "PLANES DE BIENESTAR REGIONAL AL FUNCIONARIO",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-53.13": {
    "series_code": "68.1040-53",
    "series_name": "PLANES",
    "subseries_code": "68.1040-53.13",
    "subseries_name": "PLANES DE CAPACITACION INSTITUCIONAL - PIC REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-53.15": {
    "series_code": "68.1040-53",
    "series_name": "PLANES",
    "subseries_code": "68.1040-53.15",
    "subseries_name": "PLANES DE CAPACITACIONES DE SEGURIDAD Y SALUD EN EL TRABAJO",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-53.23": {
    "series_code": "68.1040-53",
    "series_name": "PLANES",
    "subseries_code": "68.1040-53.23",
    "subseries_name": "PLANES DE PREVENCION PREPARACION Y RESPUESTA ANTE EMERGENCIAS",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-53.26": {
    "series_code": "68.1040-53",
    "series_name": "PLANES",
    "subseries_code": "68.1040-53.26",
    "subseries_name": "PLANES DE SANEAMIENTO AMBIENTAL REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-53.29": {
    "series_code": "68.1040-53",
    "series_name": "PLANES",
    "subseries_code": "68.1040-53.29",
    "subseries_name": "PLANES DE TRANSFERENCIAS DOCUMENTALES PRIMARIAS",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-53.33": {
    "series_code": "68.1040-53",
    "series_name": "PLANES",
    "subseries_code": "68.1040-53.33",
    "subseries_name": "PLANES ESTRATEGICO DE SEGURIDAD VIAL REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-55": {
    "series_code": "68.1040-55",
    "series_name": "PROCESOS DE DEVOLUCION DE AHORROS DE AFILIADOS AL FONDO NACIONAL DE VIVIENDA DEL SENA",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "AÑO",
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRES"
    ]
  },
  "68.1040-58": {
    "series_code": "68.1040-58",
    "series_name": "PROCESO DE PRESTAMOS SOBRE AHORROS FONDO NACIONAL DE VIVIENDA DEL SENA",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "AÑO",
      "TIPO DE IDENTIFICACION",
      "NUMERO DE IDENTIFICACION",
      "APELLIDOS Y NOMBRES"
    ]
  },
  "68.1040-75": {
    "series_code": "68.1040-75",
    "series_name": "PROCESOS DE ELECCION DE REPRESENTANTES DE LA COMISION DEL COPASST",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "AÑO DE LA ELECCIÓN DEL COPASST"
    ]
  },
  "68.1040-76": {
    "series_code": "68.1040-76",
    "series_name": "PROCESOS DE ELECCION DE REPRESENTANTES DEL COMITE DE CONVENCIA LABORAL REGIONAL",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-80.01": {
    "series_code": "68.1040-80",
    "series_name": "PROCESOS RETIROS DE CESANTIAS",
    "subseries_code": "68.1040-80.01",
    "subseries_name": "PROCESOS DE RETIRO CESANTIAS FONDO NACIONAL DE AHORRO-FNA",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-80.02": {
    "series_code": "68.1040-80",
    "series_name": "PROCESOS RETIROS DE CESANTIAS",
    "subseries_code": "68.1040-80.02",
    "subseries_name": "PROCESOS DE RETIRO DE CESANTIAS -SENA",
    "values": [
      "AÑO"
    ]
  },
  "68.1040-84": {
    "series_code": "68.1040-84",
    "series_name": "PROCESOS JUDICIALES LIQUIDACION SENTENCIAS",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "NUMERO DEL PROCESO JUDICIAL",
      "TIPO DE IDENTIFICACION DEL BENEFICIARIO",
      "NUMERO DE IDENTIFICACION DEL BENEFICIARIO",
      "APELLIDOS NOMBRES O RAZON SOCIAL DEL BENEFICIARIO"
    ]
  },
  "68.1040-85.14": {
    "series_code": "68.1040-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1040-85.14",
    "subseries_name": "PROGRAMAS DE ELEMENTOS DE PROTECCION PERSONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-85.19": {
    "series_code": "68.1040-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1040-85.19",
    "subseries_name": "PROGRAMAS DE INOCUIDAD ALIMENTARIA",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-85.21": {
    "series_code": "68.1040-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1040-85.21",
    "subseries_name": "PROGRAMAS DE INSPECCIONES PLANEADAS A SITIOS DE TRABAJO REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-85.23": {
    "series_code": "68.1040-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1040-85.23",
    "subseries_name": "PROGRAMA DE RIESGO QUIMICO REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-85.25": {
    "series_code": "68.1040-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1040-85.25",
    "subseries_name": "PROGRAMAS DE TAREAS CRITICAS REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-85.27": {
    "series_code": "68.1040-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1040-85.27",
    "subseries_name": "PROGRAMAS DE VIGILANCIAS EPIDEMIOLOGICAS REGIONAL",
    "values": [
      "REGIONAL",
      "AÑO"
    ]
  },
  "68.1040-85.29": {
    "series_code": "68.1040-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1040-85.29",
    "subseries_name": "PROGRAMAS GENERALES DE ESTIMULOS REGIONAL",
    "values": [
      "NO. CONVOCATORIA",
      "TIPO DE IDENTIFICACION",
      "NO. DE IDENTIFICACION",
      "APELLIDOS NOMBRES",
      "UNIVERSIDAD",
      "NIVEL DE FORMACION",
      "PROGRAMA"
    ]
  },
  "68.1040-90": {
    "series_code": "68.1040-90",
    "series_name": "REGISTROS Y CONTROLES DE CONSULTAS Y PRESTAMOS DE DOCUMENTOS",
    "subseries_code": "",
    "subseries_name": "REGISTROS Y CONTROLES DE CONSULTAS Y PRESTAMOS DE DOCUMENTOS",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-27": {
    "series_code": "68.1050-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD"
    ]
  },
  "68.1050-42.04": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.04",
    "subseries_name": "INFORMES DE ATENCION A LAS ALERTAS TEMPRANAS PARA PREVENCION DEL RECLUTAMIENTO",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.05": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.05",
    "subseries_name": "INFORMES DE ATENCION A POBLACION ADOLESCENTES Y JOVENES VULNERABLES",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.06": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.06",
    "subseries_name": "INFORMES DE ATENCION A POBLACION INDIGENA Y RROM",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.07": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.07",
    "subseries_name": "INFORMES DE ATENCION A POBLACION MIGRANTE",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.08": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.08",
    "subseries_name": "INFORMES DE ATENCION A POBLACION MUJERES EQUIDAD Y GENERO",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.09": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.09",
    "subseries_name": "INFORMES DE ATENCION A POBLACION VULNERABLE ACCION INTEGRAL CONTRA MINAS ANTIPERSONA",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.10": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.10",
    "subseries_name": "INFORMES DE ATENCION A POBLACION VULNERABLE NEGRAS, AFROCOLOMBIANAS, PALENQUERAS Y RAIZALES",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.29": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.29",
    "subseries_name": "INFORMES DE GESTION",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.43": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.43",
    "subseries_name": "INFORMES DE ORIENTACION E INTERMEDIACION LABORAL",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.48": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.48",
    "subseries_name": "INFORMES DE REGIONALES DE LA IMPLEMENTACION DEL  PROGRAMA DE ATENCION A POBLACION VICTIMA",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.75": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.75",
    "subseries_name": "INFORMES REGIONALES DE ATENCION A POBLACION CON DISCAPACIDAD",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-42.76": {
    "series_code": "68.1050-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1050-42.76",
    "subseries_name": "INFORMES REGIONALES DE ATENCION A POBLACION REINTEGRADA",
    "values": [
      "AÑO"
    ]
  },
  "68.1050-53.19": {
    "series_code": "68.1050-53",
    "series_name": "PLANES",
    "subseries_code": "68.1050-53.19",
    "subseries_name": "PLANES DE EMPRENDIMIENTO PARA POBLACION VICTIMA DEL DESPLAZAMIENTO POR EL CONFLICTO ARMADO",
    "values": [
      "APELLIDOS Y NOMBRES DEL EMPRENDEDOR",
      "NUMERO DE DOCUMENTO",
      "AÑO"
    ]
  },
  "68.1050-66": {
    "series_code": "68.1050-66",
    "series_name": "PROCESOS DE ATENCION DE JUSTICIA Y PAZ A POBLACION VICTIMA DE LA VIOLENCIA",
    "subseries_code": "",
    "subseries_name": "PROCESOS DE ATENCION DE JUSTICIA Y PAZ A POBLACION VICTIMA DE LA VIOLENCIA",
    "values": [
      "NO SENTENCIA",
      "AÑO"
    ]
  },
  "68.1050-67": {
    "series_code": "68.1050-67",
    "series_name": "PROCESOS DE ATENCION DE RESTITUCION DE TIERRAS POBLACION VICTIMA DE LA VIOLENCIA",
    "subseries_code": "",
    "subseries_name": "PROCESOS DE ATENCION DE RESTITUCION DE TIERRAS POBLACION VICTIMA DE LA VIOLENCIA",
    "values": [
      "NO SENTENCIA",
      "AÑO"
    ]
  },
  "68.1060-27": {
    "series_code": "68.1060-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD"
    ]
  },
  "68.1060-42.29": {
    "series_code": "68.1060-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1060-42.29",
    "subseries_name": "INFORMES DE GESTION",
    "values": [
      "AÑO"
    ]
  },
  "68.1060-42.32": {
    "series_code": "68.1060-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1060-42.32",
    "subseries_name": "INFORMES DE GESTION CURRICULAR DEL CATALOGO DE PROGRAMAS FORMACION PROFESIONAL INTEGRAL – PFI",
    "values": [
      "AÑO"
    ]
  },
  "68.1060-85.32": {
    "series_code": "68.1060-85",
    "series_name": "PROGRAMAS",
    "subseries_code": "68.1060-85.32",
    "subseries_name": "PROGRAMA REGIONAL DE ATENCION A EGRESADOS",
    "values": [
      "AÑO"
    ]
  },
  "68.1080-27": {
    "series_code": "68.1080-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD"
    ]
  },
  "68.1080-42.29": {
    "series_code": "68.1080-42",
    "series_name": "INFORMES",
    "subseries_code": "68.1080-42.29",
    "subseries_name": "INFORMES DE GESTION",
    "values": [
      "AÑO"
    ]
  },
  "68.1080-61.01": {
    "series_code": "68.1080-61",
    "series_name": "PROCESOS",
    "subseries_code": "68.1080-61.01",
    "subseries_name": "PROCESOS DE COBROS DE CARTERA",
    "values": [
      "AÑO",
      "APELLIDOS NOMBRE/O RAZON SOCIAL"
    ]
  },
  "68.1080-61.02": {
    "series_code": "68.1080-61",
    "series_name": "PROCESOS",
    "subseries_code": "68.1080-61.02",
    "subseries_name": "PROCESOS DE FISCALIZACIÓN CUOTA CONTRATO DE APRENDIZAJE, APORTES PARAFISCALES, FIC",
    "values": [
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NUMERO DE IDENTIFICACION TRIBUTARIA",
      "AÑO"
    ]
  },
  "68.1080-61.03": {
    "series_code": "68.1080-61",
    "series_name": "PROCESOS",
    "subseries_code": "68.1080-61.03",
    "subseries_name": "PROCESOS DE REGULACION CUOTA CONTRATO DE APRENDIZAJE",
    "values": [
      "APELLIDOS NOMBRES O RAZON SOCIAL",
      "NUMERO DE IDENTIFICACION TRIBUTARIA",
      "AÑO"
    ]
  },
  "68.681040-27": {
    "series_code": "68.681040-27",
    "series_name": "DERECHOS DE PETICION",
    "subseries_code": "",
    "subseries_name": "",
    "values": [
      "APELLIDOS Y NOMBRES DEL PETICIONARIO",
      "TIPO DE DOCUMENTO",
      "NO. DE DOCUMENTO",
      "NO. RADICADO SENA SOLICITUD"
    ]
  }
};

function buildLabelsObject(values = []) {
    const obj = {};
    for (let i = 1; i <= 8; i++) {
        obj[`meta_${i}`] = values[i - 1] ? String(values[i - 1]).trim() : '';
    }
    return obj;
}

function isEmptyOrGenericLabels(raw) {
    if (!raw) return true;
    let obj = raw;
    if (typeof raw === 'string') {
        const t = raw.trim();
        if (!t || t === '{}' || t === 'null') return true;
        try { obj = JSON.parse(t); } catch (_) { return true; }
    }
    if (!obj || typeof obj !== 'object') return true;
    for (let i = 1; i <= 8; i++) {
        const v = String(obj[`meta_${i}`] || '').trim();
        if (v && !/^valor\s*\d+$/i.test(v)) return false;
    }
    return true;
}

/**
 * Sincroniza de forma idempotente metadata_labels en trd_series y trd_subseries
 * para todas las series y subseries de la Regional Santander (68.10xx y 68.681040).
 */
async function ensureRegionalMetadataSchema(pool, { force = false } = {}) {
    const SCHEMA_VERSION_KEY = 'regional_metadata_schema_version';
    const TARGET_VERSION = 'v11_2026_12_28';

    let firstApply = force;
    if (!firstApply) {
        try {
            const vRes = await pool.query('SELECT value FROM system_settings WHERE key = $1', [SCHEMA_VERSION_KEY]);
            if (vRes.rowCount === 0 || vRes.rows[0].value !== TARGET_VERSION) {
                firstApply = true;
            }
        } catch (_) {
            firstApply = true;
        }
    }

    let updatedSeries = 0;
    let updatedSubseries = 0;
    let createdSubseries = 0;

    // Agrupar también por series_code padre para fallback en series complejas cuyos hijos comparten esquema
    const parentSeriesFallback = new Map();

    for (const [code, entry] of Object.entries(REGIONAL_METADATA_CATALOG)) {
        const labelsJson = JSON.stringify(buildLabelsObject(entry.values));

        if (entry.subseries_code) {
            if (!parentSeriesFallback.has(entry.series_code)) {
                parentSeriesFallback.set(entry.series_code, labelsJson);
            }
            const subRes = await pool.query(
                'SELECT id, metadata_labels FROM trd_subseries WHERE subseries_code = $1',
                [entry.subseries_code]
            );
            if (subRes.rowCount > 0) {
                for (const row of subRes.rows) {
                    if (firstApply || isEmptyOrGenericLabels(row.metadata_labels)) {
                        if (row.metadata_labels !== labelsJson) {
                            await pool.query(
                                'UPDATE trd_subseries SET metadata_labels = $1 WHERE id = $2',
                                [labelsJson, row.id]
                            );
                            updatedSubseries++;
                        }
                    }
                }
            } else if (entry.subseries_name) {
                // Si la serie padre existe en BD pero faltaba esta subserie del Esquema Oficial, crearla con sus metadatos
                const pRes = await pool.query(
                    'SELECT id FROM trd_series WHERE series_code = $1 ORDER BY id ASC LIMIT 1',
                    [entry.series_code]
                );
                if (pRes.rowCount > 0) {
                    await pool.query(
                        'INSERT INTO trd_subseries (series_id, subseries_code, subseries_name, folder_hierarchy, metadata_labels) VALUES ($1, $2, $3, $4, $5)',
                        [pRes.rows[0].id, entry.subseries_code, entry.subseries_name, HIER_SUB_DEFAULT, labelsJson]
                    );
                    createdSubseries++;
                }
            }
        } else {
            // Serie simple (sin subserie)
            const serRes = await pool.query(
                'SELECT id, metadata_labels FROM trd_series WHERE series_code = $1',
                [entry.series_code]
            );
            for (const row of serRes.rows) {
                if (firstApply || isEmptyOrGenericLabels(row.metadata_labels)) {
                    if (row.metadata_labels !== labelsJson) {
                        await pool.query(
                            'UPDATE trd_series SET metadata_labels = $1 WHERE id = $2',
                            [labelsJson, row.id]
                        );
                        updatedSeries++;
                    }
                }
            }
        }
    }

    // Aplicar fallback en series padre complejas si aún no tienen metadata_labels
    for (const [serCode, fallbackJson] of parentSeriesFallback.entries()) {
        const pRes = await pool.query(
            'SELECT id, metadata_labels FROM trd_series WHERE series_code = $1',
            [serCode]
        );
        for (const row of pRes.rows) {
            if (isEmptyOrGenericLabels(row.metadata_labels)) {
                await pool.query(
                    'UPDATE trd_series SET metadata_labels = $1 WHERE id = $2',
                    [fallbackJson, row.id]
                );
                updatedSeries++;
            }
        }
    }

    if (firstApply) {
        await pool.query(
            `INSERT INTO system_settings (key, value, updated_at)
             VALUES ($1, $2, CURRENT_TIMESTAMP)
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
            [SCHEMA_VERSION_KEY, TARGET_VERSION]
        ).catch(() => {});
    }

    return {
        catalogEntries: Object.keys(REGIONAL_METADATA_CATALOG).length,
        updatedSeries,
        updatedSubseries,
        createdSubseries,
    };
}

module.exports = {
    REGIONAL_METADATA_CATALOG,
    buildLabelsObject,
    ensureRegionalMetadataSchema,
};
