const express = require('express');
const db = require('../db');
const router = express.Router();

// LISTAR
router.get('/', async (req, res) => {
  try {
    const [marcas] = await db.query('SELECT * FROM marcas ORDER BY nome');
    res.render('marcas/lista', { marcas, erro: req.query.erro || null });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao listar marcas.');
  }
});

// FORMULÁRIO NOVO
router.get('/novo', (req, res) => {
  res.render('marcas/form', { marca: {}, erro: null });
});

// SALVAR NOVO
router.post('/', async (req, res) => {
  const nome = (req.body.nome || '').trim();
  if (nome.length < 2) {
    return res.render('marcas/form', { marca: { nome }, erro: 'O nome deve ter pelo menos 2 caracteres.' });
  }
  try {
    await db.query('INSERT INTO marcas (nome) VALUES (?)', [nome]);
    res.redirect('/marcas');
  } catch (e) {
    const msg = e.code === 'ER_DUP_ENTRY' ? 'Essa marca já existe.' : 'Não foi possível salvar a marca.';
    if (e.code !== 'ER_DUP_ENTRY') console.error(e);
    res.render('marcas/form', { marca: { nome }, erro: msg });
  }
});

// FORMULÁRIO EDITAR
router.get('/:id/editar', async (req, res) => {
  try {
    const [linhas] = await db.query('SELECT * FROM marcas WHERE id = ?', [req.params.id]);
    if (linhas.length === 0) return res.redirect('/marcas');
    res.render('marcas/form', { marca: linhas[0], erro: null });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao carregar a marca.');
  }
});

// SALVAR EDIÇÃO
router.post('/:id', async (req, res) => {
  const nome = (req.body.nome || '').trim();
  if (nome.length < 2) {
    return res.render('marcas/form', { marca: { id: req.params.id, nome }, erro: 'O nome deve ter pelo menos 2 caracteres.' });
  }
  try {
    await db.query('UPDATE marcas SET nome = ? WHERE id = ?', [nome, req.params.id]);
    res.redirect('/marcas');
  } catch (e) {
    const msg = e.code === 'ER_DUP_ENTRY' ? 'Essa marca já existe.' : 'Não foi possível atualizar a marca.';
    if (e.code !== 'ER_DUP_ENTRY') console.error(e);
    res.render('marcas/form', { marca: { id: req.params.id, nome }, erro: msg });
  }
});

// EXCLUIR
router.post('/:id/excluir', async (req, res) => {
  try {
    await db.query('DELETE FROM marcas WHERE id = ?', [req.params.id]);
    res.redirect('/marcas');
  } catch (e) {
    if (e.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.redirect('/marcas?erro=' + encodeURIComponent('Não é possível excluir: existem perfumes dessa marca.'));
    }
    console.error(e);
    res.status(500).send('Erro ao excluir a marca.');
  }
});

module.exports = router;