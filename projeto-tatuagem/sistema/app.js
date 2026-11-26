const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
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
const scrypt = promisify(crypto.scrypt);
const umaHora = 60 * 60;
const cookie = { httpOnly: true, sameSite: "strict", path: "/" };

const db = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "tatoo_db",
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

async function senhaValida(senha, hash) {
  if (hash.startsWith("$2"))
    return !bcrypt.truncates(senha) && bcrypt.compare(senha, hash);

  // Aceita os hashes da primeira versão do SQL.
  if (!/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/i.test(hash)) return false;
  const [, sal, esperado] = hash.split("$");
  const calculado = await scrypt(senha, Buffer.from(sal, "hex"), 64);
  return crypto.timingSafeEqual(calculado, Buffer.from(esperado, "hex"));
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
    senha.length > 255
  ) {
    return invalidos();
  }

  const [usuarios] = await db.execute(
    "SELECT id_usuario, nome, senha_hash FROM usuarios WHERE email = ?",
    [email],
  );
  const usuario = usuarios[0];
  if (!usuario || !(await senhaValida(senha, usuario.senha_hash)))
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

// Clientes
async function mostrarClientes(
  req,
  res,
  { id, form, erro, status = 200 } = {},
) {
  const busca = texto(req.query.busca).slice(0, 120);
  const termo = busca.replace(/[!%_]/g, "!$&");
  const [lista] = await db.execute(
    "SELECT * FROM clientes WHERE nome LIKE ? ESCAPE '!' ORDER BY nome, id_cliente",
    ["%" + termo + "%"],
  );
  const clientes = lista.map((cliente) => ({
    ...cliente,
    cpf: mostrarCpf(cliente.cpf_criptografado),
  }));
  res.status(status).send(
    mostrar("clientes", {
      busca,
      busca_url: encodeURIComponent(busca),
      clientes,
      editando: Boolean(id),
      acao: id ? "/clientes/" + id : "/clientes",
      form,
      erro,
    }),
  );
}

app.get("/clientes", async (req, res) => {
  const id = req.query.editar;
  if (id === undefined) return mostrarClientes(req, res);
  if (!idValido(id)) return falha(res, 400, "Cliente inválido.", "/clientes");

  const [[cliente]] = await db.execute(
    "SELECT * FROM clientes WHERE id_cliente = ?",
    [id],
  );
  if (!cliente) return falha(res, 404, "Cliente não encontrado.", "/clientes");
  return mostrarClientes(req, res, {
    id,
    form: { ...cliente, cpf: mostrarCpf(cliente.cpf_criptografado) },
  });
});

async function salvarCliente(req, res) {
  const id = req.params.id;
  if (id !== undefined && !idValido(id))
    return falha(res, 400, "Cliente inválido.", "/clientes");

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
    return mostrarClientes(req, res, {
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
      "INSERT INTO clientes (nome, cpf_criptografado, telefone, email) VALUES (?, ?, ?, ?)",
      valores,
    );
  } else {
    const [resultado] = await db.execute(
      "UPDATE clientes SET nome = ?, cpf_criptografado = ?, telefone = ?, email = ? WHERE id_cliente = ?",
      [...valores, id],
    );
    if (!resultado.affectedRows)
      return falha(res, 404, "Cliente não encontrado.", "/clientes");
  }
  res.redirect("/clientes");
}

app.post("/clientes", salvarCliente);
app.put("/clientes/:id", salvarCliente);

// Projetos
async function mostrarProjetos(res, form = {}, erro = "", status = 200) {
  const [projetos] = await db.execute(
    "SELECT p.*, c.nome AS cliente FROM projetos p JOIN clientes c ON c.id_cliente = p.id_cliente ORDER BY p.id_projeto",
  );
  const [lista] = await db.execute(
    "SELECT id_cliente, nome FROM clientes ORDER BY nome, id_cliente",
  );
  const clientes = lista.map((c) => ({
    ...c,
    selecionado: String(c.id_cliente) === form.id_cliente,
  }));
  res
    .status(status)
    .send(mostrar("projetos", { projetos, clientes, form, erro }));
}

app.get("/projetos", (req, res) => mostrarProjetos(res));

app.post("/projetos", async (req, res) => {
  const form = {
    id_cliente: req.body?.id_cliente,
    titulo: texto(req.body?.titulo),
    descricao: texto(req.body?.descricao),
  };
  if (
    !idValido(form.id_cliente) ||
    !form.titulo ||
    form.titulo.length > 120 ||
    form.descricao.length > 2000
  ) {
    return mostrarProjetos(
      res,
      form,
      "Selecione um cliente e preencha um título válido. A descrição aceita até 2.000 caracteres.",
      400,
    );
  }
  try {
    await db.execute(
      "INSERT INTO projetos (id_cliente, titulo, descricao) VALUES (?, ?, ?)",
      [form.id_cliente, form.titulo, form.descricao || null],
    );
  } catch (erro) {
    if (erro.code !== "ER_NO_REFERENCED_ROW_2") throw erro;
    return mostrarProjetos(res, form, "Selecione um cliente cadastrado.", 400);
  }
  res.redirect("/projetos");
});

// Sessões
async function mostrarSessoes(res, form = {}, erro = "", status = 200) {
  const [lista] = await db.execute(
    "SELECT s.*, p.titulo, p.descricao, c.id_cliente, c.nome, c.cpf_criptografado, c.telefone, c.email " +
      "FROM sessoes s JOIN projetos p ON p.id_projeto = s.id_projeto " +
      "JOIN clientes c ON c.id_cliente = p.id_cliente ORDER BY s.data_sessao, s.id_sessao",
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
    "SELECT p.id_projeto, p.titulo, c.nome FROM projetos p JOIN clientes c ON c.id_cliente = p.id_cliente ORDER BY p.titulo, p.id_projeto",
  );
  const projetos = opcoes.map((p) => ({
    ...p,
    selecionado: String(p.id_projeto) === form.id_projeto,
  }));
  res
    .status(status)
    .send(mostrar("sessoes", { sessoes, projetos, form, erro }));
}

app.get("/sessoes", (req, res) => mostrarSessoes(res));

app.post("/sessoes", async (req, res) => {
  const form = {
    id_projeto: req.body?.id_projeto,
    data_sessao: texto(req.body?.data_sessao),
  };
  const data = dataParaBanco(form.data_sessao);
  if (!idValido(form.id_projeto) || !data) {
    return mostrarSessoes(
      res,
      form,
      "Selecione um projeto e informe uma data e um horário válidos.",
      400,
    );
  }
  try {
    await db.execute(
      "INSERT INTO sessoes (id_projeto, data_sessao) VALUES (?, ?)",
      [form.id_projeto, data],
    );
  } catch (erro) {
    if (erro.code !== "ER_NO_REFERENCED_ROW_2") throw erro;
    return mostrarSessoes(res, form, "Selecione um projeto cadastrado.", 400);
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
  console.log("Estúdio rodando em http://127.0.0.1:" + porta),
);
