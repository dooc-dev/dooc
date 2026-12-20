class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.52"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.52/dooc-darwin-arm64.tar.gz"
      sha256 "46e0a0cd97cbf04c6cf6cbc41f5fe979d45b46443531103242a795acaed01990"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.52/dooc-darwin-x64.tar.gz"
      sha256 "2fa9a1732888603dd0aadb50b738182d2a49741071bd06bdba757ab50292b030"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.52/dooc-linux-arm64.tar.gz"
      sha256 "436d0b1184f4d9e070f64ec6a308d203db6ea13a855f9bc7c888f09e683bd092"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.52/dooc-linux-x64.tar.gz"
      sha256 "08097b7b06f046f4398d9c8e245c1530e759e016b31efd23f6d2387cb582de4b"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
