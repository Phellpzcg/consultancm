const express = require("express");
const https = require("https");
const fs = require("fs");

const app = express();
app.use(express.json({ limit: "2mb" }));

const SVRS_URL =
  "https://dfe-servico.svrs.rs.gov.br/ws/ccgConsGTIN/ccgConsGTIN.asmx";

const SOAP_NS = "http://www.portalfiscal.inf.br/nfe/wsdl/ccgConsGTIN";

// Middleware de autenticação básica para proteger o proxy
const AUTH_TOKEN = process.env.PROXY_SECRET || "troque-esse-token";

app.use((req, res, next) => {
  const token = req.headers["x-proxy-secret"];
  if (token !== AUTH_TOKEN) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
});

/**
 * POST /consultar-gtin
 * Body: { pfxBase64: string, pfxSenha: string, gtin: string }
 */
app.post("/consultar-gtin", async (req, res) => {
  const { pfxBase64, pfxSenha, gtin } = req.body;

  if (!pfxBase64 || !pfxSenha || !gtin) {
    return res.status(400).json({ error: "pfxBase64, pfxSenha e gtin são obrigatórios" });
  }

  // Monta o XML SOAP 1.2
  const xmlBody = `<?xml version="1.0" encoding="UTF-8"?>
<soap12:Envelope 
  xmlns:soap12="http://www.w3.org/2003/05/soap-envelope" 
  xmlns:nfe="http://www.portalfiscal.inf.br/nfe/wsdl/ccgConsGTIN">
  <soap12:Header/>
  <soap12:Body>
    <nfe:ccgConsGTIN>
      <nfe:nfeDadosMsg>
        <consGTIN versao="1.00" xmlns="http://www.portalfiscal.inf.br/nfe">
          <GTIN>${gtin}</GTIN>
        </consGTIN>
      </nfe:nfeDadosMsg>
    </nfe:ccgConsGTIN>
  </soap12:Body>
</soap12:Envelope>`;

  try {
    // Converte base64 → Buffer do .pfx
    const pfxBuffer = Buffer.from(pfxBase64, "base64");

    // Cria agente HTTPS com mTLS usando o .pfx
    const agent = new https.Agent({
      pfx: pfxBuffer,
      passphrase: pfxSenha,
      rejectUnauthorized: true,
    });

    const fetch = (await import("node-fetch")).default;

    const response = await fetch(SVRS_URL, {
      method: "POST",
      agent,
      headers: {
        "Content-Type": 'application/soap+xml; charset=utf-8; action="' + SOAP_NS + '"',
        SOAPAction: SOAP_NS,
      },
      body: xmlBody,
    });

    const rawXml = await response.text();

    // Retorna o XML bruto — a function Base44 vai parsear
    res.json({
      status: response.status,
      xml: rawXml,
    });
  } catch (err) {
    console.error("Erro proxy mTLS:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get("/health", (req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Proxy rodando na porta ${PORT}`));
