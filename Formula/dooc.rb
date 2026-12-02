class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.31"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.31/dooc-darwin-arm64.tar.gz"
      sha256 "b5cafa4fb972ed48a0470526d9ad7a6b9f03aa64849b5cd0a3b8479cd89927a9"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.31/dooc-darwin-x64.tar.gz"
      sha256 "b277c23b95ca0fa1d72b1bff026c243555ba591b8e2723ab6e39d6bc81bf09e2"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.31/dooc-linux-arm64.tar.gz"
      sha256 "80eefc78fb9ae633b7f9f69edb819dcc44f139e29c3c9b200814cf98cbfd378a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.31/dooc-linux-x64.tar.gz"
      sha256 "9d504137b529c5a890cb5cc6636687605f7fea5b6450cbbe1bf8a28e8c96ef8e"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
