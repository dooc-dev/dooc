class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.51"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.51/dooc-darwin-arm64.tar.gz"
      sha256 "74a2e523d8aad76d35426dd66a48d9a816a28b216732b59245432e86c331b24a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.51/dooc-darwin-x64.tar.gz"
      sha256 "458d245a2203017ae6fb40c9fe38346f848884c5e4173eedb506525c532af515"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.51/dooc-linux-arm64.tar.gz"
      sha256 "1b308a83e2e07196346109d0b805729622f48321ea7f05f96305ed28a2c5dabd"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.51/dooc-linux-x64.tar.gz"
      sha256 "30d6293763a041d5f6ac395a16bd41470cbc26a4703e763778d2832878780074"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
