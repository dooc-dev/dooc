class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.62"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.62/dooc-darwin-arm64.tar.gz"
      sha256 "90fb192edc48ca63b36ae9dd5ea634c20369de83829e1f39f38bc39abd6f6091"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.62/dooc-darwin-x64.tar.gz"
      sha256 "e9b04b91ad807647d831045a1965a8bcefe5cf5bbd1916d66bd67dcad3e2be6f"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.62/dooc-linux-arm64.tar.gz"
      sha256 "34f6f532b1ff73038fa5ea151c2640ddd3e117795e7afadbf532a7a69ac47ed0"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.62/dooc-linux-x64.tar.gz"
      sha256 "ae84fd7842c9e62debcee73c247c5658ccad87f84d1b9c05c759548eafae40c4"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
