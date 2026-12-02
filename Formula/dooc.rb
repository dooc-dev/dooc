class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.33"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.33/dooc-darwin-arm64.tar.gz"
      sha256 "7a8be0582ec64acac71ede439e3751d30f3d2f5389144528abcad2676f358c4a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.33/dooc-darwin-x64.tar.gz"
      sha256 "24e4753a846131595029b32e75d9026eb4357a24d8df7fbbdeec18955d6bbc32"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.33/dooc-linux-arm64.tar.gz"
      sha256 "f7c184608665ff7dd6e766387284979509a4ca6db8e9ccc7c407e261f566f403"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.33/dooc-linux-x64.tar.gz"
      sha256 "73245c5f079202cc3c30dde118bd27941ad2fd54f4816ea7f22585c967a63e6c"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
