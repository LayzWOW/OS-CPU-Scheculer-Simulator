package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"syscall"
	"time"
)

//go:embed build/*
var embeddedFiles embed.FS

func openBrowser(targetURL string) {
	// Give the HTTP server a brief moment to start accepting connections
	time.Sleep(100 * time.Millisecond)

	// Try launching in standalone app window mode first (Chromium / Chrome / Brave)
	appCandidates := []string{
		"google-chrome",
		"brave-browser",
		"chromium-browser",
		"chromium",
	}

	for _, browser := range appCandidates {
		if path, err := exec.LookPath(browser); err == nil {
			cmd := exec.Command(path, fmt.Sprintf("--app=%s", targetURL))
			if err := cmd.Start(); err == nil {
				return
			}
		}
	}

	// Fallback to default system browser via xdg-open or OS-specific command
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "linux":
		cmd = exec.Command("xdg-open", targetURL)
	case "darwin":
		cmd = exec.Command("open", targetURL)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	default:
		cmd = exec.Command("xdg-open", targetURL)
	}

	_ = cmd.Start()
}

func main() {
	// Subtree fs so build/ becomes the root
	buildFS, err := fs.Sub(embeddedFiles, "build")
	if err != nil {
		log.Fatalf("Failed to load embedded filesystem: %v", err)
	}

	// Bind to an ephemeral port on localhost
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatalf("Failed to bind local port: %v", err)
	}
	defer listener.Close()

	port := listener.Addr().(*net.TCPAddr).Port
	appURL := fmt.Sprintf("http://127.0.0.1:%d", port)

	fmt.Println("=======================================================")
	fmt.Println("  OS CPU Scheduler Simulator (Self-Contained Runner)")
	fmt.Println("=======================================================")
	fmt.Printf("App running at: %s\n", appURL)
	fmt.Println("Launching app window... (Press Ctrl+C to stop)")

	// Launch window/browser
	go openBrowser(appURL)

	// Clean shutdown channel
	stopChan := make(chan os.Signal, 1)
	signal.Notify(stopChan, os.Interrupt, syscall.SIGTERM)

	server := &http.Server{
		Handler: http.FileServer(http.FS(buildFS)),
	}

	go func() {
		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server error: %v", err)
		}
	}()

	<-stopChan
	fmt.Println("\nShutting down server...")
}
