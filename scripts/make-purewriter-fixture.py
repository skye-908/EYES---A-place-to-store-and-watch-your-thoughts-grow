"""Makes tests/fixtures/pureWriter.pwb: a small, made-up 純純寫作 backup in the
app's format (a 7-Zip archive, LZMA2, holding its SQLite database), for the
import tests. Needs py7zr (pip install py7zr). Run from the repository root."""
import os, sqlite3, tempfile, py7zr

tmp = tempfile.mkdtemp()
dbp = os.path.join(tmp, 'PureWriterBackup-2books-6documents-test.db')
c = sqlite3.connect(dbp)
c.executescript('''
CREATE TABLE Folder (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdTime INTEGER NOT NULL, description TEXT, rank INTEGER NOT NULL, deleted INTEGER NOT NULL);
CREATE TABLE Category (id TEXT PRIMARY KEY, folderId TEXT NOT NULL, name TEXT NOT NULL, description TEXT, rank INTEGER NOT NULL, orderKey TEXT, deleted INTEGER NOT NULL);
CREATE TABLE Article (id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL, folderId TEXT NOT NULL, categoryId TEXT, rank INTEGER NOT NULL, orderKey TEXT, createTime INTEGER NOT NULL, updateTime INTEGER NOT NULL, deleted INTEGER NOT NULL);
''')
T = 1700000000000
c.executemany('insert into Folder values (?,?,?,?,?,?)', [
    ('f_sea', '海上的燈塔', T, '一個關於燈塔守望者的故事。', 0, 0),
    ('f_notes', '靈感雜記', T, None, 1, 0),
    ('f_old', '舊稿（已刪）', T, None, 2, 1),
    ('PW_Trash', '回收站', T, None, 3, 0),
])
c.executemany('insert into Category values (?,?,?,?,?,?,?)', [
    ('c_2', 'f_sea', '第二卷 風暴', None, 20000, '000000000002000000', 0),
    ('c_1', 'f_sea', '第一卷 啟程', '燈塔初登場。', 10000, '000000000001000000', 0),
    ('c_gone', 'f_sea', '刪掉的卷', None, 30000, '000000000003000000', 1),
])
c.executemany('insert into Article values (?,?,?,?,?,?,?,?,?,?)', [
    ('a_pro', '序章', '　　海風吹過岬角。\n\n　　燈塔的光一閃一閃。', 'f_sea', None, 0, '000000000001000000', T, T + 1, 0),
    ('a_12', '第二章 霧', '霧從海面升起。\n\n\n她數著燈光。', 'f_sea', 'c_1', 10006, '000000000002000000', T, T + 2, 0),
    ('a_11', '第一章 守望者', '老人爬上一百二十級台階。\r\n每晚如此。', 'f_sea', 'c_1', 10003, '000000000001000000', T, T + 3, 0),
    ('a_21', '第三章 <雷> & 雨', '雷聲在遠方。', 'f_sea', 'c_2', 20003, '000000000001000000', T, T + 4, 0),
    ('a_del', '刪掉的章', '不該出現。', 'f_sea', 'c_1', 10009, '000000000003000000', T, T, 1),
    ('a_idea', '', '關於一隻會說話的貓的想法，牠住在燈塔的地下室裡，每天晚上都會出來。\n第二行。', 'f_notes', None, 0, '000000000001000000', T, T + 5, 0),
    ('a_trash', '丟掉的', '在回收站。', 'PW_Trash', None, 0, None, T, T, 0),
])
c.commit(); c.close()
open(os.path.join(tmp, 'users.xml'), 'w').write('<map />')
out = 'tests/fixtures/pureWriter.pwb'
if os.path.exists(out): os.remove(out)
with py7zr.SevenZipFile(out, 'w', filters=[{'id': py7zr.FILTER_LZMA2}]) as z:
    z.write(dbp, os.path.basename(dbp))
    z.write(os.path.join(tmp, 'users.xml'), 'users.xml')
print(out, os.path.getsize(out))
