const express = require('express')
const bodyParser = require('body-parser')
const cors = require('cors')
const sqlite3 = require('sqlite3').verbose()
const path = require('path')
const XLSX = require('xlsx')

const app = express()
app.use(cors())
app.use(bodyParser.json())

const DBFILE = path.join(__dirname, 'db.sqlite')
const db = new sqlite3.Database(DBFILE)

// init tables
db.serialize(()=>{
  db.run(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE, password TEXT)`)
  db.run(`CREATE TABLE IF NOT EXISTS transactions (id INTEGER PRIMARY KEY, user_id INTEGER, date TEXT, type TEXT, category TEXT, amount REAL, note TEXT, account TEXT)`)
  // add demo admin user if not exists
  db.get('SELECT id FROM users WHERE username=?', ['Abay21'], (e,row)=>{ if(!row) db.run('INSERT INTO users (username,password) VALUES (?,?)', ['Abay21','212121']) })
})

// simple auth (demo). returns a token equal to username for simplicity
app.post('/auth/register', (req,res)=>{
  const { username, password } = req.body
  if(!username || !password) return res.status(400).json({ error:'username/password required' })
  db.run('INSERT INTO users (username,password) VALUES (?,?)', [username,password], function(err){
    if(err) return res.status(500).json({ error:'user exists or db error' })
    res.json({ id: this.lastID, username })
  })
})

app.post('/auth/login', (req,res)=>{
  const { username, password } = req.body
  db.get('SELECT id, username FROM users WHERE username=? AND password=?', [username,password], (err,row)=>{
    if(err) return res.status(500).json({ error:'db' })
    if(!row) return res.status(401).json({ error:'invalid credentials' })
    // demo token (insecure): use username as token
    res.json({ token: row.username, username: row.username, user_id: row.id })
  })
})

function getUserIdFromToken(req, cb){
  const token = req.headers['authorization'] || ''
  if(!token) return cb(null)
  db.get('SELECT id FROM users WHERE username=?', [token], (err,row)=>{ if(err) return cb(null); cb(row?row.id:null) })
}

app.get('/transactions', (req,res)=>{
  getUserIdFromToken(req, (user_id)=>{
    if(!user_id) return res.status(401).json({ error:'no token' })
    db.all('SELECT * FROM transactions WHERE user_id=? ORDER BY date ASC', [user_id], (err, rows)=>{
      if(err) return res.status(500).json({ error:'db' })
      res.json(rows)
    })
  })
})

app.post('/transactions', (req,res)=>{
  getUserIdFromToken(req, (user_id)=>{
    if(!user_id) return res.status(401).json({ error:'no token' })
    const { date, type, category, amount, note, account } = req.body
    db.run('INSERT INTO transactions (user_id,date,type,category,amount,note,account) VALUES (?,?,?,?,?,?,?)', [user_id,date,type,category,amount,note,account], function(err){
      if(err) return res.status(500).json({ error:'db' })
      db.get('SELECT * FROM transactions WHERE id=?', [this.lastID], (e,row)=>{ if(e) return res.status(500).json({ error:'db' }); res.json(row) })
    })
  })
})

// export transactions for a month for current user as xlsx
app.get('/export', (req,res)=>{
  const month = req.query.month
  if(!month) return res.status(400).send('month required, format YYYY-MM')
  getUserIdFromToken(req, (user_id)=>{
    if(!user_id) return res.status(401).json({ error:'no token' })
    const [y,m] = month.split('-')
    const from = `${y}-${m}-01`
    const next = new Date(Number(y), Number(m)-1+1, 1)
    const to = `${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-01`
    db.all('SELECT date,type,category,amount,note,account FROM transactions WHERE user_id=? AND date>=? AND date<? ORDER BY date', [user_id, from, to], (err, rows)=>{
      if(err) return res.status(500).send('db error')
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Transaksi')
      const buf = XLSX.write(wb, { type:'buffer', bookType:'xlsx' })
      res.setHeader('Content-Disposition', `attachment; filename=transaksi_${month}.xlsx`)
      res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.send(buf)
    })
  })
})

const PORT = process.env.PORT || 4000
app.listen(PORT, ()=> console.log('Server running on', PORT))
