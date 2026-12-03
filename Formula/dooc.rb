class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.34"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.34/dooc-darwin-arm64.tar.gz"
      sha256 "eea53ec7b6b030f6712bc4e7b19757554bbed9e509b2284072296500e4025030"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.34/dooc-darwin-x64.tar.gz"
      sha256 "e7a0bc9385b0f20a890218d7da8b0db31955b7462979c0bf8ef09a572528ea80"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.34/dooc-linux-arm64.tar.gz"
      sha256 "587081e45598d780eee0976560b60b9730b5a3bd91cc51a96020edd246bda4c8"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.34/dooc-linux-x64.tar.gz"
      sha256 "ff7164397555a778b14b1e181b34bc299c6ffc190b1df848f66710af128c4def"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
