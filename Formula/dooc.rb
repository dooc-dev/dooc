class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.55"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.55/dooc-darwin-arm64.tar.gz"
      sha256 "2e7e08499d33e3df3f6cca7c5e3688be102dc3217d72f5d308369a3a99dd5357"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.55/dooc-darwin-x64.tar.gz"
      sha256 "91e147b8b05a727d740ba0a5254e2cdde4c04217b15a9df858ace5a5de4de3df"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.55/dooc-linux-arm64.tar.gz"
      sha256 "71d7a178a7e70d77824b432fe1fef5f9f3b95c69d34aecc8a78e8bccba0f2308"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.55/dooc-linux-x64.tar.gz"
      sha256 "8e36e88e325ff089702de2a15eb4c4dbd0c1517d048ed93bf3f07c386c288971"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
