const express = require('express');
const db = require('../db');
const router = express.Router();

function lerForm(body) {
  return {
    nome: (body.nome || '').trim(),
    email: (body.email || '').trim().toLowerCase(),
    telefone: (body.telefone || '').trim()
  };
}

function validar(d) {
  if (d.nome.length < 2) return 'O nome deve ter pelo menos 2 caracteres.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return 'Informe um e-mail válido.';
  if (d.telefone && !/^[0-9()\s+-]{8,20}$/.test(d.telefone)) return 'Telefone inválido. Use apenas números, espaços, parênteses e hífen.';
  return null;
}

// LISTAR (com busca)
router.get('/', async (req, res) => {
  try {
    const busca = (req.query.busca || '').trim();
    let sql = 'SELECT * FROM clientes';
    const params = [];
    if (busca) {
      sql += ' WHERE nome LIKE ? OR email LIKE ?';
      params.push('%' + busca + '%', '%' + busca + '%');
    }
    sql += ' ORDER BY nome';
    const [clientes] = await db.query(sql, params);
    res.render('clientes/lista', { clientes, busca, erro: req.query.erro || null });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao listar clientes.');
  }
});

// FORMULÁRIO NOVO
router.get('/novo', (req, res) => {
  res.render('clientes/form', { cliente: {}, erro: null });
});

// SALVAR NOVO
router.post('/', async (req, res) => {
  const dados = lerForm(req.body);
  const erro = validar(dados);
  if (erro) return res.render('clientes/form', { cliente: dados, erro });
  try {
    await db.query(
      'INSERT INTO clientes (nome, email, telefone) VALUES (?, ?, ?)',
      [dados.nome, dados.email, dados.telefone || null]
    );
    res.redirect('/clientes');
  } catch (e) {
    const msg = e.code === 'ER_DUP_ENTRY' ? 'Já existe um cliente com esse e-mail.' : 'Não foi possível salvar o cliente.';
    if (e.code !== 'ER_DUP_ENTRY') console.error(e);
    res.render('clientes/form', { cliente: dados, erro: msg });
  }
});

// FORMULÁRIO EDITAR
router.get('/:id/editar', async (req, res) => {
  try {
    const [linhas] = await db.query('SELECT * FROM clientes WHERE id = ?', [req.params.id]);
    if (linhas.length === 0) return res.redirect('/clientes');
    res.render('clientes/form', { cliente: linhas[0], erro: null });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao carregar o cliente.');
  }
});

// SALVAR EDIÇÃO
router.post('/:id', async (req, res) => {
  const dados = lerForm(req.body);
  dados.id = req.params.id;
  const erro = validar(dados);
  if (erro) return res.render('clientes/form', { cliente: dados, erro });
  try {
    await db.query(
      'UPDATE clientes SET nome = ?, email = ?, telefone = ? WHERE id = ?',
      [dados.nome, dados.email, dados.telefone || null, req.params.id]
    );
    res.redirect('/clientes');
  } catch (e) {
    const msg = e.code === 'ER_DUP_ENTRY' ? 'Já existe um cliente com esse e-mail.' : 'Não foi possível atualizar o cliente.';
    if (e.code !== 'ER_DUP_ENTRY') console.error(e);
    res.render('clientes/form', { cliente: dados, erro: msg });
  }
});

// EXCLUIR
router.post('/:id/excluir', async (req, res) => {
  try {
    await db.query('DELETE FROM clientes WHERE id = ?', [req.params.id]);
    res.redirect('/clientes');
  } catch (e) {
    if (e.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.redirect('/clientes?erro=' + encodeURIComponent('Não é possível excluir: este cliente possui pedidos.'));
    }
    console.error(e);
    res.status(500).send('Erro ao excluir o cliente.');
  }
});

module.exports = router;