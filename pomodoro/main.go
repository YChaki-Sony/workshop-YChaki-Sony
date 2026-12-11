// Pomodoro timer app
package main

import (
	"flag"
	"log"
	"net/http"
	"time"
)

func main() {
	addr := flag.String("addr", "localhost:8080", "待ち受けアドレス")
	flag.Parse()

	handler, err := newHandler()
	if err != nil {
		log.Fatal(err)
	}

	server := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	log.Printf("listening on http://%s", *addr)
	log.Fatal(server.ListenAndServe())
}
