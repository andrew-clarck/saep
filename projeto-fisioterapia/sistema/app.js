const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const express = require("express");
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const Mustache = require("mustache");

require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

const jwtSecret = process.env.JWT_SECRET || "";
const chaveHex = process.env.CPF_CHAVE_HEX || "";
if (Buffer.byteLength(jwtSecret) < 32 || !/^[0-9a-f]{64}$/i.test(chaveHex)) {
  console.error(
    "Configure JWT_SECRET e CPF_CHAVE_HEX no arquivo .env. Consulte o README.",
  );
  process.exit(1);
}

const chaveCpf = Buffer.from(chaveHex, "hex");
const umaHora = 60 * 60;
const cookie = { httpOnly: true, sameSite: "strict", path: "/" };

const db = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "fisio_db",
  dateStrings: true,
  charset: "utf8mb4",
});

const app = express();
app.disable("x-powered-by");
app.get("/estilo.css", (req, res) =>
  res.sendFile(path.join(__dirname, "publico", "estilo.css")),
);
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method === "POST" && req.body?._method === "PUT") req.method = "PUT";
  next();
});

function mostrar(pagina, dados = {}) {
  const arquivo = path.join(__dirname, "paginas", pagina + ".html");
  return Mustache.render(fs.readFileSync(arquivo, "utf8"), dados);
}

function falha(res, status, mensagem, voltar) {
  return res.status(status).send(mostrar("erro", { mensagem, voltar }));
}

function texto(valor) {
  return typeof valor === "string" ? valor.trim() : "";
}

function idValido(valor) {
  return (
    typeof valor === "string" &&
    /^[1-9]\d{0,9}$/.test(valor) &&
    Number(valor) <= 2147483647
  );
}

function emailValido(email) {
  return email.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function criptografarCpf(cpf) {
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv("aes-256-gcm", chaveCpf, iv);
  const cifrado = Buffer.concat([cifra.update(cpf, "ascii"), cifra.final()]);
  return Buffer.concat([iv, cifra.getAuthTag(), cifrado]);
}

function mostrarCpf(registro) {
  const cifra = crypto.createDecipheriv(
    "aes-256-gcm",
    chaveCpf,
    registro.subarray(0, 12),
  );
  cifra.setAuthTag(registro.subarray(12, 28));
  const cpf = Buffer.concat([
    cifra.update(registro.subarray(28)),
    cifra.final(),
  ]).toString("ascii");
  return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
}

function dataParaBanco(data) {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(data) ||
    data.slice(0, 4) < "1000"
  )
    return null;
  const instante = new Date(data + ":00Z");
  if (
    Number.isNaN(instante.getTime()) ||
    instante.toISOString().slice(0, 16) !== data
  )
    return null;
  return data.replace("T", " ") + ":00";
}

// Login e painel
app.get("/", (req, res) => res.send(mostrar("login")));

app.post("/login", async (req, res) => {
  const email = texto(req.body?.email).toLowerCase();
  const senha = req.body?.senha;
  const invalidos = () =>
    res
      .status(401)
      .send(mostrar("login", { email, erro: "E-mail ou senha inválidos." }));
  if (
    !emailValido(email) ||
    typeof senha !== "string" ||
    !senha ||
    bcrypt.truncates(senha)
  ) {
    return invalidos();
  }

  const [usuarios] = await db.execute(
    "SELECT id_usuario, nome, senha_hash FROM usuarios WHERE email = ?",
    [email],
  );
  const usuario = usuarios[0];
  if (!usuario || !(await bcrypt.compare(senha, usuario.senha_hash)))
    return invalidos();

  const token = jwt.sign(
    { id: usuario.id_usuario, nome: usuario.nome },
    jwtSecret,
    { expiresIn: umaHora },
  );
  res.cookie("token", token, { ...cookie, maxAge: umaHora * 1000 });
  res.redirect("/principal");
});

app.post("/sair", (req, res) => {
  res.clearCookie("token", cookie);
  res.redirect("/");
});

app.use((req, res, next) => {
  try {
    req.usuario = jwt.verify(req.cookies.token, jwtSecret, {
      algorithms: ["HS256"],
    });
  } catch {
    res.clearCookie("token", cookie);
    return res.redirect("/");
  }
  next();
});

app.get("/principal", (req, res) =>
  res.send(mostrar("principal", { nome: req.usuario.nome })),
);

// Pacientes
async function mostrarPacientes(
  req,
  res,
  { id, form, erro, status = 200 } = {},
) {
  const busca = texto(req.query.busca).slice(0, 120);
  const termo = busca.replace(/[!%_]/g, "!$&");
  const [lista] = await db.execute(
    "SELECT * FROM pacientes WHERE nome LIKE ? ESCAPE '!' ORDER BY nome, id_paciente",
    ["%" + termo + "%"],
  );
  const pacientes = lista.map((paciente) => ({
    ...paciente,
    cpf: mostrarCpf(paciente.cpf_criptografado),
  }));
  res.status(status).send(
    mostrar("pacientes", {
      busca,
      busca_url: encodeURIComponent(busca),
      pacientes,
      editando: Boolean(id),
      acao: id ? "/pacientes/" + id : "/pacientes",
      form,
      erro,
    }),
  );
}

app.get("/pacientes", async (req, res) => {
  const id = req.query.editar;
  if (id === undefined) return mostrarPacientes(req, res);
  if (!idValido(id)) return falha(res, 400, "Paciente inválido.", "/pacientes");

  const [[paciente]] = await db.execute(
    "SELECT * FROM pacientes WHERE id_paciente = ?",
    [id],
  );
  if (!paciente)
    return falha(res, 404, "Paciente não encontrado.", "/pacientes");
  return mostrarPacientes(req, res, {
    id,
    form: { ...paciente, cpf: mostrarCpf(paciente.cpf_criptografado) },
  });
});

async function salvarPaciente(req, res) {
  const id = req.params.id;
  if (id !== undefined && !idValido(id))
    return falha(res, 400, "Paciente inválido.", "/pacientes");

  const form = {
    nome: texto(req.body?.nome),
    cpf: texto(req.body?.cpf),
    telefone: texto(req.body?.telefone),
    email: texto(req.body?.email),
  };
  const cpf = form.cpf.replace(/[.-]/g, "");
  if (
    !form.nome ||
    form.nome.length > 120 ||
    !/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(form.cpf) ||
    !form.telefone ||
    form.telefone.length > 20 ||
    (form.email && !emailValido(form.email))
  ) {
    return mostrarPacientes(req, res, {
      id,
      form,
      status: 400,
      erro: "Preencha nome, CPF com 11 dígitos, telefone e, se informado, um e-mail válido.",
    });
  }

  const valores = [
    form.nome,
    criptografarCpf(cpf),
    form.telefone,
    form.email || null,
  ];
  if (id === undefined) {
    await db.execute(
      "INSERT INTO pacientes (nome, cpf_criptografado, telefone, email) VALUES (?, ?, ?, ?)",
      valores,
    );
  } else {
    const [resultado] = await db.execute(
      "UPDATE pacientes SET nome = ?, cpf_criptografado = ?, telefone = ?, email = ? WHERE id_paciente = ?",
      [...valores, id],
    );
    if (!resultado.affectedRows)
      return falha(res, 404, "Paciente não encontrado.", "/pacientes");
  }
  res.redirect("/pacientes");
}

app.post("/pacientes", salvarPaciente);
app.put("/pacientes/:id", salvarPaciente);

// Planos
async function mostrarPlanos(res, form = {}, erro = "", status = 200) {
  const [planos] = await db.execute(
    "SELECT p.*, c.nome AS paciente FROM planos_tratamento p JOIN pacientes c ON c.id_paciente = p.id_paciente ORDER BY p.id_plano",
  );
  const [lista] = await db.execute(
    "SELECT id_paciente, nome FROM pacientes ORDER BY nome, id_paciente",
  );
  const pacientes = lista.map((c) => ({
    ...c,
    selecionado: String(c.id_paciente) === form.id_paciente,
  }));
  res.status(status).send(mostrar("planos", { planos, pacientes, form, erro }));
}

app.get("/planos", (req, res) => mostrarPlanos(res));

app.post("/planos", async (req, res) => {
  const form = {
    id_paciente: req.body?.id_paciente,
    titulo: texto(req.body?.titulo),
    descricao: texto(req.body?.descricao),
  };
  if (
    !idValido(form.id_paciente) ||
    !form.titulo ||
    form.titulo.length > 120 ||
    form.descricao.length > 2000
  ) {
    return mostrarPlanos(
      res,
      form,
      "Selecione um paciente e preencha um título válido. A descrição aceita até 2.000 caracteres.",
      400,
    );
  }
  try {
    await db.execute(
      "INSERT INTO planos_tratamento (id_paciente, titulo, descricao) VALUES (?, ?, ?)",
      [form.id_paciente, form.titulo, form.descricao || null],
    );
  } catch (erro) {
    if (erro.code !== "ER_NO_REFERENCED_ROW_2") throw erro;
    return mostrarPlanos(res, form, "Selecione um paciente cadastrado.", 400);
  }
  res.redirect("/planos");
});

// Sessões
async function mostrarSessoes(res, form = {}, erro = "", status = 200) {
  const [lista] = await db.execute(
    "SELECT s.*, p.titulo, p.descricao, c.id_paciente, c.nome, c.cpf_criptografado, c.telefone, c.email " +
      "FROM sessoes s JOIN planos_tratamento p ON p.id_plano = s.id_plano " +
      "JOIN pacientes c ON c.id_paciente = p.id_paciente ORDER BY s.data_sessao, s.id_sessao",
  );
  const sessoes = lista.map((s) => {
    const [dia, hora] = s.data_sessao.split(" ");
    return {
      ...s,
      cpf: mostrarCpf(s.cpf_criptografado),
      data_br: dia.split("-").reverse().join("/") + " às " + hora.slice(0, 5),
      data_input: s.data_sessao.slice(0, 16).replace(" ", "T"),
    };
  });
  const [opcoes] = await db.execute(
    "SELECT p.id_plano, p.titulo, c.nome FROM planos_tratamento p JOIN pacientes c ON c.id_paciente = p.id_paciente ORDER BY p.titulo, p.id_plano",
  );
  const planos = opcoes.map((p) => ({
    ...p,
    selecionado: String(p.id_plano) === form.id_plano,
  }));
  res.status(status).send(mostrar("sessoes", { sessoes, planos, form, erro }));
}

app.get("/sessoes", (req, res) => mostrarSessoes(res));

app.post("/sessoes", async (req, res) => {
  const form = {
    id_plano: req.body?.id_plano,
    data_sessao: texto(req.body?.data_sessao),
  };
  const data = dataParaBanco(form.data_sessao);
  if (!idValido(form.id_plano) || !data) {
    return mostrarSessoes(
      res,
      form,
      "Selecione um plano e informe uma data e um horário válidos.",
      400,
    );
  }
  try {
    await db.execute(
      "INSERT INTO sessoes (id_plano, data_sessao) VALUES (?, ?)",
      [form.id_plano, data],
    );
  } catch (erro) {
    if (erro.code !== "ER_NO_REFERENCED_ROW_2") throw erro;
    return mostrarSessoes(res, form, "Selecione um plano cadastrado.", 400);
  }
  res.redirect("/sessoes");
});

app.put("/sessoes/:id", async (req, res) => {
  const id = req.params.id;
  const data = dataParaBanco(texto(req.body?.data_sessao));
  if (!idValido(id)) return falha(res, 400, "Sessão inválida.", "/sessoes");
  if (!data)
    return mostrarSessoes(
      res,
      {},
      "Informe uma data e um horário válidos.",
      400,
    );

  const [resultado] = await db.execute(
    "UPDATE sessoes SET data_sessao = ? WHERE id_sessao = ?",
    [data, id],
  );
  if (!resultado.affectedRows)
    return falha(res, 404, "Sessão não encontrada.", "/sessoes");
  res.redirect("/sessoes");
});

app.use((req, res) => falha(res, 404, "Página não encontrada.", "/principal"));
app.use((erro, req, res, next) => {
  if (res.headersSent) return next(erro);
  if (erro.status >= 400 && erro.status < 500) {
    return falha(
      res,
      erro.status,
      "Não foi possível ler os dados enviados.",
      "/principal",
    );
  }
  console.error("Erro no sistema:", erro.code || erro.name);
  falha(
    res,
    500,
    "Não foi possível concluir a operação. Verifique a configuração do sistema.",
    "/principal",
  );
});

const porta = Number(process.env.PORT || 3000);
app.listen(porta, "127.0.0.1", () =>
  console.log("Clínica rodando em http://127.0.0.1:" + porta),
);
