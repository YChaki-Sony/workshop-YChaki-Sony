package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func serve(t *testing.T, method, path string) *httptest.ResponseRecorder {
	t.Helper()

	handler, err := newHandler()
	if err != nil {
		t.Fatalf("newHandler() error = %v", err)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return rec
}

func TestHandlerServesStaticFiles(t *testing.T) {
	tests := []struct {
		path        string
		contentType string
		bodyContain string
	}{
		{path: "/", contentType: "text/html", bodyContain: `<script type="module" src="js/app.js">`},
		{path: "/styles.css", contentType: "text/css", bodyContain: ".gauge-progress"},
		{path: "/js/app.js", contentType: "text/javascript", bodyContain: "createController"},
		{path: "/js/controller.js", contentType: "text/javascript", bodyContain: "export function createController"},
		{path: "/js/timer.js", contentType: "text/javascript", bodyContain: "export function transition"},
		{path: "/js/view.js", contentType: "text/javascript", bodyContain: "export function timerView"},
		{path: "/js/progress.js", contentType: "text/javascript", bodyContain: "export function summarizeProgress"},
		{path: "/js/storage.js", contentType: "text/javascript", bodyContain: "export function loadSnapshot"},
	}

	for _, tt := range tests {
		t.Run(tt.path, func(t *testing.T) {
			rec := serve(t, http.MethodGet, tt.path)

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
			}
			if got := rec.Header().Get("Content-Type"); !strings.HasPrefix(got, tt.contentType) {
				t.Errorf("Content-Type = %q, want prefix %q", got, tt.contentType)
			}
			body, _ := io.ReadAll(rec.Body)
			if !strings.Contains(string(body), tt.bodyContain) {
				t.Errorf("body does not contain %q", tt.bodyContain)
			}
		})
	}
}

func TestHandlerServesHeadWithoutBody(t *testing.T) {
	rec := serve(t, http.MethodHead, "/")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusOK)
	}
	if rec.Body.Len() != 0 {
		t.Errorf("body length = %d, want 0", rec.Body.Len())
	}
}

func TestHandlerRedirectsIndexHTMLToRoot(t *testing.T) {
	rec := serve(t, http.MethodGet, "/index.html")

	if rec.Code != http.StatusMovedPermanently {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusMovedPermanently)
	}
	if got := rec.Header().Get("Location"); got != "./" {
		t.Errorf("Location = %q, want %q", got, "./")
	}
}

func TestHandlerRejectsUnknownPathAndMethod(t *testing.T) {
	tests := []struct {
		method string
		path   string
		want   int
	}{
		{method: http.MethodGet, path: "/missing.js", want: http.StatusNotFound},
		// web/ の外にあるファイルは埋め込まれず、配信されない
		{method: http.MethodGet, path: "/pomodoro.png", want: http.StatusNotFound},
		{method: http.MethodGet, path: "/main.go", want: http.StatusNotFound},
		// テストは web/ の外に置いているため配信されない
		{method: http.MethodGet, path: "/tests/timer.test.js", want: http.StatusNotFound},
		{method: http.MethodPost, path: "/", want: http.StatusMethodNotAllowed},
		{method: http.MethodDelete, path: "/styles.css", want: http.StatusMethodNotAllowed},
	}

	for _, tt := range tests {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			rec := serve(t, tt.method, tt.path)

			if rec.Code != tt.want {
				t.Errorf("status = %d, want %d", rec.Code, tt.want)
			}
		})
	}
}

func TestHandlerDoesNotServeFilesOutsideWebRoot(t *testing.T) {
	rec := serve(t, http.MethodGet, "/../server.go")

	if rec.Code == http.StatusOK {
		t.Fatalf("status = %d, want non-200", rec.Code)
	}
	if strings.Contains(rec.Body.String(), "package main") {
		t.Error("Go source code was served")
	}
}

func TestHandlerDoesNotListDirectories(t *testing.T) {
	for _, path := range []string{"/js/", "/js"} {
		t.Run(path, func(t *testing.T) {
			rec := serve(t, http.MethodGet, path)

			if rec.Code == http.StatusOK {
				t.Errorf("status = %d, want non-200 (directory listing must be disabled)", rec.Code)
			}
			if strings.Contains(rec.Body.String(), "app.js") {
				t.Error("directory listing exposed file names")
			}
		})
	}
}
