package main

import (
	"embed"
	"errors"
	"io/fs"
	"net/http"
	"path"
)

//go:embed web
var webFiles embed.FS

// newHandler は web/ 配下の静的ファイルを配信するハンドラーを返す。
func newHandler() (http.Handler, error) {
	root, err := fs.Sub(webFiles, "web")
	if err != nil {
		return nil, err
	}

	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServerFS(noDirectoryListingFS{root}))
	return mux, nil
}

// noDirectoryListingFS は index.html を持たないディレクトリーを存在しないものとして扱い、
// http.FileServerFS がファイル一覧を返さないようにする。
type noDirectoryListingFS struct {
	fs.FS
}

func (f noDirectoryListingFS) Open(name string) (fs.File, error) {
	file, err := f.FS.Open(name)
	if err != nil {
		return nil, err
	}

	info, err := file.Stat()
	if err != nil {
		file.Close()
		return nil, err
	}
	if !info.IsDir() {
		return file, nil
	}

	if _, err := fs.Stat(f.FS, path.Join(name, "index.html")); err != nil {
		file.Close()
		if errors.Is(err, fs.ErrNotExist) {
			return nil, fs.ErrNotExist
		}
		return nil, err
	}
	return file, nil
}
