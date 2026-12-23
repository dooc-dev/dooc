class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.61"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.61/dooc-darwin-arm64.tar.gz"
      sha256 "dffeeefe8e294481815cff031e696e4f9645b45e35c07c9afe3c256a09b07d17"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.61/dooc-darwin-x64.tar.gz"
      sha256 "665c58e1afddcf39bc44f0aa57c69e701c36816e668494c4559ce0d069069f64"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.61/dooc-linux-arm64.tar.gz"
      sha256 "e0986bc6610ebb9780adc2a2aabffb576dcabf67c9d84a458830f033cb279157"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.61/dooc-linux-x64.tar.gz"
      sha256 "959546aeb06c7e7f2ec773260dd9dc028640b852c724c938e8e205469c63ed9a"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
