class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.38"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.38/dooc-darwin-arm64.tar.gz"
      sha256 "d3dba35814a5f43a710e337dc8c765160ddf9f67a104b730ddd82d8e56c9564f"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.38/dooc-darwin-x64.tar.gz"
      sha256 "5d158ce62cac2b9540b451007ea22fd4889bc5c0794c44c837705fb364601886"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.38/dooc-linux-arm64.tar.gz"
      sha256 "74335f2827bec8fdfe18501e202378ebfb733c64e08dc6185e3cc6dcc383cf25"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.38/dooc-linux-x64.tar.gz"
      sha256 "a6e4a9b65c5d7b018c17391898f9f3bcce3ebc8eb32faac5c4e233a3b68e8a39"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
